import { expect, test, type Browser } from "@playwright/test";
import { startServer } from "../../apps/server/src/server.ts";
import { slowProxy } from "../helpers.ts";
import { CONFIG, type GameConfig } from "../../packages/game/src/index.ts";

const boot = (config: GameConfig = CONFIG) => startServer({ port: 0, tickMs: 50, seed: 1, staticDir: "apps/web/dist", config });

async function open(browser: Browser, url: string, name: string, phone = false) {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true } : { viewport: { width: 1100, height: 720 } });
  const page = await context.newPage(), got: any[] = [], errors: string[] = [];
  page.on("websocket", (ws) => ws.on("framereceived", (f) => got.push(JSON.parse(String(f.payload)))));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  await page.fill("#nickname", name);
  await page.click("#enter");
  await expect(page.locator("#lobby")).toBeVisible();
  const last = (type = "snapshot") => got.filter((m) => m.type === type).at(-1);
  return { page, got, errors, last, id: got.find((m) => m.type === "joined").id as string, shot: (n: string) => page.screenshot({ path: `test-results/shots/${n}.png` }) };
}
type Player = Awaited<ReturnType<typeof open>>;

/** 키보드로 목표 좌표까지 걷는다. 지나치면 짧게 눌러 되돌아온다. */
async function walk(p: Player, axis: "x" | "y", target: number) {
  for (let i = 0; i < 40; i++) {
    const off = target - p.last().self[axis];
    if (Math.abs(off) <= 12) return;
    const key = axis === "x" ? (off > 0 ? "ArrowRight" : "ArrowLeft") : off > 0 ? "ArrowDown" : "ArrowUp";
    await p.page.keyboard.press(key, { delay: Math.max(50, (Math.abs(off) / 185) * 1000 * 0.8) });
    await p.page.waitForTimeout(120);
  }
  throw new Error(`${axis}=${target}까지 가지 못함: ${JSON.stringify(p.last().self)}`);
}
const screen = (p: Player, name: string, timeout = 5000) => expect(p.page.locator("body")).toHaveAttribute("data-screen", name, { timeout });

test("링크로 모인 셋이 술래를 돌아가며 한 게임을 끝내고 다시 한다", async ({ browser }) => {
  const server = await boot({ ...CONFIG, hideSeconds: 4, seekSeconds: 8, resultSeconds: 3 });
  const a = await open(browser, `http://127.0.0.1:${server.port}/`, "민지");
  await expect(a.page.locator("#start")).toBeDisabled();
  const link = await a.page.inputValue("#link");
  expect(link).toMatch(/\/\?room=[A-Z2-9]{8}$/);
  const b = await open(browser, link, "<b>철수</b>");
  const c = await open(browser, link, "영희", true);
  const all = [a, b, c];
  await expect(c.page.locator("#members li")).toHaveCount(3);
  await expect(a.page.locator("#members b")).toHaveCount(0); // 별명은 HTML로 해석하지 않는다
  await expect(b.page.locator("#start")).toBeHidden();

  // 대기실에서 움직여 본다. 휴대폰은 조이스틱과 버튼이 한 화면에 다 들어와야 한다.
  const x = a.last().self.x;
  await a.page.keyboard.press("ArrowLeft", { delay: 400 });
  expect(a.last().self.x).toBeLessThan(x - 20);
  for (const id of ["#stick", "#act"]) {
    const box = (await c.page.locator(id).boundingBox())!;
    expect(box.y + box.height, id).toBeLessThanOrEqual(760);
  }
  await a.shot("1-lobby-pc");
  await c.shot("1-lobby-phone");

  await a.page.click("#start");
  const seekers: string[] = [];
  for (let r = 1; r <= 3; r++) {
    await expect.poll(() => a.last("round")?.round, { timeout: 20_000 }).toBe(r);
    const seeker = all.find((p) => p.id === a.last("round").seekerId)!;
    seekers.push(seeker.id);
    for (const p of all) {
      await screen(p, "play");
      await expect(p.page.locator("#blind")).toBeVisible({ visible: p === seeker });
    }
    if (r === 1) { await seeker.shot("2-blind"); await all.find((p) => p !== seeker)!.shot("2-hiding"); }
    for (const p of all) await screen(p, "result", 20_000);
    await expect(a.page.locator("#records li").first()).toBeVisible();
    if (r === 1) { await a.shot("3-round-pc"); await c.shot("3-round-phone"); }
  }
  expect(new Set(seekers).size).toBe(3);
  for (const p of all) await expect.poll(() => p.last("final_result")?.rows.length, { timeout: 8000 }).toBe(3);
  await expect(b.page.locator("#rematch")).toBeHidden();
  await a.page.click("#copy-result");
  await expect(a.page.locator("#copy-result")).toHaveText("복사했어요!");
  await a.shot("4-final-pc");
  await c.shot("4-final-phone");
  await a.page.click("#rematch");
  for (const p of all) await screen(p, "play");
  await expect(c.page.locator("#round")).toHaveText("1/3 라운드");
  expect(all.flatMap((p) => p.errors)).toEqual([]);
  await server.close();
});

test("두 명이면 컴퓨터 친구가 끼고, 가구째 찔린 사람은 유령이 되어 가짜 소리를 내며, 상대가 나가면 대기실로 돌아온다", async ({ browser }) => {
  const server = await boot();
  const a = await open(browser, `http://127.0.0.1:${server.port}/`, "가");
  const b = await open(browser, await a.page.inputValue("#link"), "나", true);
  await a.page.click("#start");
  await screen(a, "play"); await screen(b, "play");
  const seeker = a.last("round").seekerId === a.id ? a : b, hider = seeker === a ? b : a;
  expect(a.last("room").members.filter((m: any) => m.bot)).toHaveLength(1);

  await walk(hider, "y", 602); // 상자 밑
  await walk(hider, "x", 480);
  await expect.poll(() => seeker.last().phase, { timeout: 15_000 }).toBe("seeking");
  const hidden = seeker.got.filter((m) => m.type === "snapshot" && m.phase !== "lobby" && m.visiblePlayers.some((p: any) => p.id === hider.id));
  expect(hidden).toEqual([]);
  await walk(seeker, "y", 530);
  await walk(seeker, "x", 480);
  await seeker.page.keyboard.press("ArrowDown", { delay: 400 }); // 상자에 막힌 채 아래를 본다
  await hider.shot("5-hider");
  await seeker.page.keyboard.press("Space");
  await expect.poll(() => hider.last().self.flying).toBe(true);
  await seeker.shot("6-caught");
  await expect.poll(() => hider.last().self.role).toBe("ghost");
  // 바람 유령: 친구에게서 떨어져 가짜 소리를 내면 술래에게도 물결이 간다.
  await expect(hider.page.locator("#act")).toContainText("가짜 뿌웅");
  await walk(hider, "x", seeker.last().self.x);
  await walk(hider, "y", seeker.last().self.y);
  const heard = seeker.got.length;
  for (let i = 0; i < 8 && hider.last().haunt?.tooClose; i++) await hider.page.keyboard.press("ArrowUp", { delay: 300 });
  await hider.page.keyboard.press("Space");
  await expect.poll(() => hider.last().haunt.readyIn).toBeGreaterThan(5);
  await expect.poll(() => seeker.got.slice(heard).some((m) => m.noises?.length)).toBe(true);
  await seeker.shot("6b-fake-toot");
  expect(seeker.got.some((m) => m.type === "snapshot" && (m.haunt || m.visiblePlayers.some((p: any) => p.role === "ghost")))).toBe(false);
  await hider.shot("7-ghost");

  await hider.page.close();
  await screen(seeker, "lobby", 30_000); // 20초 동안은 자리를 지켜 준다
  await expect(seeker.page.locator("#lobby-text")).toContainText("모두 나가서");
  expect([...a.errors, ...b.errors]).toEqual([]);
  await server.close();
});

test("왕복 150ms가 넘는 연결에서 새로고침, 끊김, 서버 재시작을 겪어도 이어서 한다", async ({ browser }) => {
  let server = await boot();
  const proxy = await slowProxy(server.port, 75, 20);
  const a = await open(browser, `http://127.0.0.1:${proxy.port}/`, "가");
  const b = await open(browser, await a.page.inputValue("#link"), "나", true);
  await a.page.click("#start");
  await screen(a, "play"); await screen(b, "play");

  // 새로고침: 별명을 다시 묻지 않고 같은 자리로 돌아온다.
  const id = b.id;
  await b.page.reload();
  await screen(b, "play", 10_000);
  expect(b.last("joined").id).toBe(id);
  await expect.poll(() => a.last("room").members.find((m: any) => m.id === id)).toMatchObject({ away: false, bot: false });

  // 갑자기 끊김: 안내가 나왔다가 스스로 이어진다.
  proxy.cut();
  await expect(a.page.locator("#reconnect")).toBeVisible();
  await expect(a.page.locator("#reconnect")).toBeHidden({ timeout: 10_000 });
  await screen(a, "play"); await screen(b, "play");
  const seeker = a.last("round").seekerId === a.id ? a : b;
  await expect.poll(() => seeker.last().phase, { timeout: 15_000 }).toBe("seeking");

  // 느린 연결에서도 조작이 먹는다.
  const x = seeker.last().self.x;
  await seeker.page.keyboard.press("ArrowLeft", { delay: 500 });
  await expect.poll(() => seeker.last().self.x).toBeLessThan(x - 40);
  await seeker.page.keyboard.press("Space");
  await expect.poll(() => seeker.last().needles).toBe(4);

  // 서버 재시작: 방이 없어졌다고 알리고 새 방을 만들게 한다.
  const port = server.port;
  await server.close();
  server = await startServer({ port, tickMs: 50, seed: 2, staticDir: "apps/web/dist" });
  await screen(a, "home", 15_000);
  await expect(a.page.locator("#home-text")).toContainText("방이 없어졌어요");
  await a.page.click("#enter");
  await screen(a, "lobby");
  expect([...a.errors, ...b.errors]).toEqual([]);
  proxy.close();
  await server.close();
});

test("화면 갱신이 멈춰 있어도 조작은 서버로 간다", async ({ browser }) => {
  const server = await boot();
  const a = await open(browser, `http://127.0.0.1:${server.port}/`, "가");
  await a.page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await a.page.waitForTimeout(300); // 이미 예약된 마지막 갱신이 지나가게 한다
  const x = a.last().self.x;
  await a.page.keyboard.press("ArrowLeft", { delay: 400 });
  await expect.poll(() => a.last().self.x).toBeLessThan(x - 40);
  await server.close();
});

test("없어진 방의 링크로 들어오면 새 방을 만들 수 있게 안내한다", async ({ browser }) => {
  const server = await boot();
  const page = await (await browser.newContext()).newPage();
  await page.goto(`http://127.0.0.1:${server.port}/?room=ZZZZ9999`);
  await page.fill("#nickname", "늦은이");
  await page.click("#enter");
  await expect(page.locator("#home-error")).toContainText("방이 없어졌어요");
  await page.click("#new-room");
  await expect(page.locator("#enter")).toHaveText("방 만들기");
  await server.close();
});
