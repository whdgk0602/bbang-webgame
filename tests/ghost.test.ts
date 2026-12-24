import { describe, expect, test } from "vitest";
import { CONFIG, DT, SIZE, SOLIDS, bodyRadius, createGame, stepGame, viewFor, type GameState, type Input, type Noise } from "../packages/game/src/index.ts";
import { botInput, newMind } from "../packages/game/src/bot.ts";
import { Predictor } from "../apps/web/src/predict.ts";

const go = (x: number, y: number, action = false): Input => ({ x, y, action });
const press = go(0, 0, true);
const OPEN = { x: 250, y: 440 };

/** a는 유령, b는 멀리 숨어 있다. */
function haunted(ghost: object = OPEN, seed = 1) {
  const g = createGame({ seed, seekerId: "s", hiderIds: ["a", "b"] });
  while (g.phase === "hiding") stepGame(g, {});
  Object.assign(g.seeker, { x: 640, y: 440, angle: 0 });
  Object.assign(g.hiders[0]!, { status: "ghost", ...ghost });
  Object.assign(g.hiders[1]!, { x: 1100, y: 1100 });
  return { g, a: g.hiders[0]!, b: g.hiders[1]! };
}
function run(g: GameState, seconds: number, inputs: Record<string, Input> = {}) {
  const noises: Noise[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) { stepGame(g, inputs); noises.push(...g.noises); }
  return noises;
}

describe("바람 유령", () => {
  test("벽을 통과해 돌아다니고 맵 밖으로는 못 나간다", () => {
    const wall = SOLIDS[0]!, { g, a } = haunted({ x: wall.x - 40, y: wall.y + wall.h / 2 });
    run(g, 0.5, { a: go(1, 0) });
    expect(a.x).toBeCloseTo(wall.x - 40 + CONFIG.ghostSpeed * 0.5, 0);
    run(g, 10, { a: go(1, 1) });
    expect(Math.max(a.x, a.y)).toBeLessThan(SIZE);
  });
  test("한 번 누르면 점점 작아지는 뿌웅이 누른 자리에서 난다", () => {
    const { g } = haunted();
    const n = [...run(g, DT, { a: press }), ...run(g, 2, { a: go(1, 0) })];
    expect(n.length).toBeGreaterThanOrEqual(2);
    expect(n.every((q) => q.x === n[0]!.x && q.y === n[0]!.y)).toBe(true);
    for (let i = 1; i < n.length; i++) expect(n[i]!.radius).toBeLessThan(n[i - 1]!.radius);
  });
  test("10초에 한 번만 낼 수 있고, 누르고만 있으면 다시 나지 않는다", () => {
    const { g } = haunted();
    expect(run(g, 2, { a: press }).length).toBeGreaterThan(0);
    run(g, DT);
    expect(run(g, 7.8, { a: press })).toEqual([]); // 9.85초
    expect(run(g, 1, { a: press })).toEqual([]);
    run(g, DT);
    expect(run(g, DT, { a: press })).toHaveLength(1);
  });
  test("다른 숨는 사람과 120 안에서는 낼 수 없고, 못 낸 것은 횟수에 들어가지 않는다", () => {
    const { g, b } = haunted();
    Object.assign(b, { x: OPEN.x + 110, y: OPEN.y });
    expect(viewFor(g, "a").haunt).toEqual({ readyIn: 0, tooClose: true });
    expect(run(g, DT, { a: press })).toEqual([]);
    run(g, DT);
    Object.assign(b, { x: OPEN.x + 130, y: OPEN.y });
    expect(viewFor(g, "a").haunt).toEqual({ readyIn: 0, tooClose: false });
    expect(run(g, DT, { a: press }).filter((n) => n.playerId === "a")).toHaveLength(1);
    expect(viewFor(g, "a").haunt!.readyIn).toBeGreaterThan(9);
  });
  test("잡힐 때 누르고 있던 버튼으로는 나지 않는다", () => {
    const { g, a } = haunted({ status: "flying", flyLeft: 0.2, flyX: 1, flyY: 0 });
    expect(run(g, 1, { a: press }).filter((n) => n.playerId === "a")).toEqual([]);
    expect(a.status).toBe("ghost");
  });
  test("벽 속에서 내도 소리는 사람이 있을 수 있는 자리에서 난다", () => {
    let tried = 0;
    for (const w of SOLIDS) {
      const { g } = haunted({ x: w.x + w.w / 2, y: w.y + w.h / 2 });
      const [n] = run(g, DT, { a: press });
      if (!n) continue; // b와 가까운 벽
      tried++;
      for (const q of SOLIDS) expect(n.x > q.x && n.x < q.x + q.w && n.y > q.y && n.y < q.y + q.h).toBe(false);
    }
    expect(tried).toBeGreaterThan(10);
  });
  test("컴퓨터가 맡은 유령은 가만히 있는다", () => {
    const { g, a } = haunted();
    expect(botInput(g, a, newMind(1))).toEqual(go(0, 0));
  });
  test("브라우저가 유령의 움직임도 예측한다", () => {
    const { g } = haunted(), p = new Predictor(), v = viewFor(g, "a");
    p.reconcile(v.self, 0, v.phase);
    for (let i = 1; i <= 4; i++) { p.tick(go(1, 0), i, i * 50); stepGame(g, { a: go(1, 0) }); }
    expect(p.view(250)!.x).toBeGreaterThan(OPEN.x + 40);
    expect(p.view(250)!.x).toBeCloseTo(viewFor(g, "a").self.x, 0);
  });
});

describe("술래는 유령을 알아챌 수 없다", () => {
  test("유령이 바로 앞에 있어도 메시지에 없다. 숨는 사람에게는 보인다", () => {
    const { g } = haunted({ x: 680, y: 440 });
    expect(viewFor(g, "s").visiblePlayers).toEqual([]);
    expect(viewFor(g, "s").haunt).toBeUndefined();
    expect(viewFor(g, "b").visiblePlayers.map((p) => [p.id, p.role])).toEqual([["s", "seeker"], ["a", "ghost"]]);
    expect(viewFor(g, "b").haunt).toBeUndefined();
  });
  test("가짜 뿌웅은 같은 자리에서 같은 크기로 뀐 진짜와 메시지가 완전히 같다", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const fake = haunted({ x: 500, y: 440 }, seed);
      const views: { noises: unknown; events: unknown }[] = [], radii: number[] = [];
      for (let i = 0; i < 40; i++) {
        stepGame(fake.g, { a: i ? go(0, 1) : press });
        const v = viewFor(fake.g, "s");
        views.push({ noises: v.noises, events: v.events });
        radii.push(...fake.g.noises.map((n) => n.radius));
      }
      // 첫 소리의 반경에서 크기를 되돌려, 진짜 사람이 그 크기에서 바람을 뺀다.
      const z = ((radii[0]! - CONFIG.noiseBase) / CONFIG.noisePerSize) ** (1 / CONFIG.noiseExponent);
      expect(bodyRadius(z)).toBeLessThanOrEqual(bodyRadius(1));
      const real = haunted({ x: 1100, y: 100 }, seed);
      Object.assign(real.b, { x: 500, y: 440, z });
      let heard = 0;
      for (let i = 0; i < 40; i++) {
        stepGame(real.g, { b: go(0, 0, heard < radii.length) });
        heard += real.g.noises.length;
        const v = viewFor(real.g, "s");
        expect({ noises: v.noises, events: v.events }).toEqual(views[i]);
      }
    }
  });
});
