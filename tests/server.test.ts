import { afterEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import { CONFIG } from "../packages/game/src/index.ts";
import { startServer } from "../apps/server/src/server.ts";

let close = async () => {};
afterEach(() => close());

async function boot(config = CONFIG, more: Partial<Parameters<typeof startServer>[0]> = {}) {
  const server = await startServer({ port: 0, tickMs: 2, seed: 1, config, staticDir: "apps/web", lanOrigin: "http://192.168.0.9:3000", ...more });
  close = server.close;
  return server.port;
}
async function client(port: number, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers }), got: any[] = [];
  ws.on("message", (d) => got.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once("open", r));
  const until = async (f: (m: any) => boolean) => {
    for (;;) { const m = got.find(f); if (m) return m; await new Promise((r) => setTimeout(r, 5)); }
  };
  return { ws, got, until, send: (m: object) => ws.send(JSON.stringify(m)) };
}

test("실제 WebSocket으로 방을 만들고 코드로 들어와 한 게임을 끝까지 한다", async () => {
  const port = await boot({ ...CONFIG, hideSeconds: 1, seekSeconds: 3 }), a = await client(port), b = await client(port);
  a.send({ type: "create", nickname: "가" });
  const { room, lanOrigin } = await a.until((m) => m.type === "joined");
  expect(lanOrigin).toBe("http://192.168.0.9:3000");
  b.send({ type: "join", room, nickname: "나" });
  await a.until((m) => m.type === "room" && m.members.length === 2);
  a.send({ type: "start" });
  const final = await b.until((m) => m.type === "final_result");
  expect(final.rows).toHaveLength(2);
  b.ws.close();
  await a.until((m) => m.type === "room" && m.members.some((q: any) => q.away));
  await a.until((m) => m.type === "room" && m.members.length === 1 && m.phase === "lobby" && m.notice);
}, 30_000);

test("너무 큰 메시지를 보내면 접속을 끊는다", async () => {
  const c = await client(await boot());
  const closed = new Promise((r) => c.ws.once("close", r));
  c.ws.send("x".repeat(5000));
  expect(await closed).toBe(1009);
});

test("화면 파일을 주고 폴더 밖 파일은 주지 않는다", async () => {
  const port = await boot(), at = (p: string) => fetch(`http://127.0.0.1:${port}${p}`);
  expect((await at("/index.html")).headers.get("content-type")).toContain("text/html");
  expect((await at("/")).status).toBe(200);
  expect((await at("/..%2f..%2fpackage.json")).status).toBe(404);
  expect((await at("/%E0%A4%A")).status).toBe(404);
  expect((await at("/none.js")).status).toBe(404);
});

test("미리보기 이미지 주소는 접속한 사이트 주소로 채운다", async () => {
  const html = async (more = {}, headers = {}) => { const port = await boot(CONFIG, more), t = await (await fetch(`http://127.0.0.1:${port}/?room=ABCD2345`, { headers })).text(); await close(); return { t, port }; };
  const a = await html({ publicUrl: "https://bbang.example" });
  expect(a.t).toContain('content="https://bbang.example/og.png"');
  expect(a.t).not.toContain("%ORIGIN%");
  const b = await html();
  expect(b.t).toContain(`content="http://127.0.0.1:${b.port}/og.png"`);
  close = async () => {};
});
test("미리보기 이미지가 1200×630 PNG다", async () => {
  const port = await boot(CONFIG, { staticDir: "apps/web/public" }), r = await fetch(`http://127.0.0.1:${port}/og.png`);
  expect(r.headers.get("content-type")).toBe("image/png");
  const b = Buffer.from(await r.arrayBuffer());
  expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(b.length).toBeLessThan(500_000);
});
test("방, 끝난 게임, 다시 하기의 수만 센다", async () => {
  const lines: string[] = [];
  const port = await boot({ ...CONFIG, hideSeconds: 0.5, seekSeconds: 1, resultSeconds: 0.5 }, { log: (l) => lines.push(l) }), a = await client(port), b = await client(port);
  const stats = async () => (await fetch(`http://127.0.0.1:${port}/stats`)).json();
  expect(await stats()).toMatchObject({ rooms: 0, games: 0, rematches: 0, rematchRate: null });
  a.send({ type: "create", nickname: "비밀별명" });
  const { room } = await a.until((m) => m.type === "joined");
  b.send({ type: "join", room, nickname: "나" });
  await a.until((m) => m.type === "room" && m.members.length === 2);
  a.send({ type: "start" });
  await a.until((m) => m.type === "room" && m.phase === "final");
  expect(await stats()).toMatchObject({ rooms: 1, games: 1, rematches: 0, rematchRate: 0 });
  a.got.length = 0;
  a.send({ type: "rematch" });
  await a.until((m) => m.type === "room" && m.phase === "final");
  const s = await stats();
  expect(s).toMatchObject({ rooms: 1, games: 2, rematches: 1, rematchRate: 0.5 });
  expect(Object.keys(s).sort()).toEqual(["games", "rematchRate", "rematches", "rooms", "since"]);
  expect(lines).toHaveLength(2);
  for (const secret of ["비밀별명", room, "127.0.0.1"]) expect(lines.join() + JSON.stringify(s)).not.toContain(secret);
}, 30_000);
test("프록시 뒤에서는 알려준 머리글로 사람을 구분한다", async () => {
  const port = await boot(CONFIG, { clientIpHeader: "cf-connecting-ip" });
  const from = (ip: string) => client(port, { "cf-connecting-ip": ip });
  const many = await Promise.all(Array.from({ length: 30 }, () => from("1.1.1.1")));
  const closed = async (c: Awaited<ReturnType<typeof client>>) => Promise.race([new Promise((r) => c.ws.once("close", r)), new Promise((r) => setTimeout(() => r("열림"), 200))]);
  const extra = await from("1.1.1.1"), end = closed(extra);
  expect((await extra.until((m) => m.type === "error")).code).toBe("busy"); // 프록시가 끊김을 늦게 알려주므로 글로도 알린다
  expect(await end).toBe(1008);
  expect(await closed(await from("2.2.2.2"))).toBe("열림");
  expect(many[0]!.ws.readyState).toBe(WebSocket.OPEN);
});
test("설정하지 않았으면 그 머리글을 믿지 않는다", async () => {
  const port = await boot();
  const all = await Promise.all(Array.from({ length: 31 }, (_, i) => client(port, { "cf-connecting-ip": `9.9.9.${i}` })));
  await new Promise((r) => setTimeout(r, 100));
  expect(all.filter((c) => c.ws.readyState !== WebSocket.OPEN)).toHaveLength(1);
});
test("보내는 양을 원래의 절반 아래로 줄인다", async () => {
  const c = await client(await boot());
  c.send({ type: "create", nickname: "가" });
  await c.until((m) => m.tick > 100);
  const plain = c.got.reduce((n, m) => n + JSON.stringify(m).length, 0);
  expect((c.ws as unknown as { _socket: { bytesRead: number } })._socket.bytesRead).toBeLessThan(plain / 2);
});
test("이름에 버전이 든 파일만 오래 저장하게 한다", async () => {
  const port = await boot(), at = async (p: string) => (await fetch(`http://127.0.0.1:${port}${p}`)).headers.get("cache-control");
  expect(await at("/")).toBe("no-cache");
  expect(await at("/assets/none.js")).toBe("no-cache");
});
test("접속한 본인에게 서버가 본 주소를 알려준다. 점검에 쓴다", async () => {
  const port = await boot(CONFIG, { clientIpHeader: "cf-connecting-ip" });
  const r: any = await (await fetch(`http://127.0.0.1:${port}/whoami`, { headers: { "cf-connecting-ip": "1.2.3.4", cookie: "x=1" } })).json();
  expect(r).toMatchObject({ ip: "1.2.3.4", setting: "cf-connecting-ip", headers: { "cf-connecting-ip": "1.2.3.4" } });
  expect(JSON.stringify(r)).not.toContain("cookie");
});
