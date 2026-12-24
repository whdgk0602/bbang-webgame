import { describe, expect, test } from "vitest";
import { CONFIG, addHider, createGame, createPractice, stepGame, viewFor, type GameState, type Input } from "../packages/game/src/index.ts";
import { Predictor } from "../apps/web/src/predict.ts";
import { Timeline } from "../apps/web/src/timeline.ts";

type Walk = (ms: number) => { x: number; y: number };
/** 서버와 브라우저 사이에 편도 75ms와 흔들림을 넣고 5ms 단위로 흘려보낸다. */
function simulate(g: GameState, id: string, walk: Walk, total: number) {
  let r = 7;
  const jitter = () => ((r = (r * 48271) % 2147483647) % 20);
  const up: { at: number; seq: number; input: Input }[] = [], down: { at: number; v: ReturnType<typeof viewFor>; ack: number }[] = [];
  const p = new Predictor(), log: { ms: number; x: number; y: number; sx: number; sy: number }[] = [];
  let held: Input = { x: 0, y: 0, action: false }, ack = -1, seq = 0, lastUp = 0, lastDown = 0;
  const truth = () => (id === g.seeker.id ? g.seeker : g.hiders.find((h) => h.id === id)!);
  for (let ms = 0; ms < total; ms += 5) {
    while (up[0] && up[0].at <= ms) { const m = up.shift()!; held = m.input; ack = m.seq; }
    if (ms % 50 === 0) {
      stepGame(g, { [id]: held });
      down.push({ at: (lastDown = Math.max(lastDown, ms + 75 + jitter())), v: viewFor(g, id), ack });
    }
    while (down[0] && down[0].at <= ms) { const m = down.shift()!; p.reconcile(m.v.self, m.ack, m.v.phase); }
    if (ms % 50 === 15) {
      const input = { ...walk(ms), action: false };
      p.tick(input, ++seq, ms);
      up.push({ at: (lastUp = Math.max(lastUp, ms + 75 + jitter())), seq, input });
    }
    const v = p.view(ms);
    if (v) log.push({ ms, x: v.x, y: v.y, sx: truth().x, sy: truth().y });
  }
  return log;
}
function practice(x: number, y: number) {
  const g = createPractice(1);
  addHider(g, "h");
  Object.assign(g.hiders[0]!, { x, y });
  return g;
}

describe("왕복 지연 150ms에서 내 캐릭터", () => {
  test("누르자마자 움직이기 시작한다 (예측이 없으면 150ms 넘게 걸린다)", () => {
    const log = simulate(practice(200, 440), "h", (ms) => ({ x: ms >= 1000 ? 1 : 0, y: 0 }), 1500);
    const mine = log.find((l) => l.ms >= 1000 && l.x > 202)!.ms - 1000, server = log.find((l) => l.ms >= 1000 && l.sx > 202)!.ms - 1000;
    expect(mine).toBeLessThanOrEqual(80);
    expect(server).toBeGreaterThan(80);
  });
  test("방향을 자주 바꾸고 벽에 부딪혀도 화면에서 튀지 않고, 멈추면 서버 위치와 같아진다", () => {
    const walk: Walk = (ms) => (ms > 6000 ? { x: 0, y: 0 } : { x: Math.sin(ms / 400), y: Math.cos(ms / 700) });
    for (const g of [practice(480, 480), practice(200, 440)]) {
      const log = simulate(g, "h", walk, 7000);
      let jump = 0;
      for (let i = 1; i < log.length; i++) jump = Math.max(jump, Math.hypot(log[i]!.x - log[i - 1]!.x, log[i]!.y - log[i - 1]!.y));
      expect(jump).toBeLessThan(4); // 5ms 동안 정상 이동은 약 1px
      const end = log.at(-1)!;
      expect(Math.hypot(end.x - end.sx, end.y - end.sy)).toBeLessThan(0.5);
    }
  });
  test("술래도 예측하고, 빗나가 멈춘 동안에는 앞서 나가지 않는다", () => {
    const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
    while (g.phase === "hiding") stepGame(g, {});
    const v = viewFor(g, "s"), p = new Predictor();
    p.reconcile(v.self, 0, v.phase);
    p.tick({ x: -1, y: 0, action: false }, 1, 0);
    expect(p.view(50)!.x).toBeCloseTo(v.self.x - CONFIG.seekerSpeed / 20, 1);
    stepGame(g, { s: { x: 0, y: 0, action: true } });
    const w = viewFor(g, "s"), q = new Predictor();
    expect(w.self.stunned).toBe(true);
    q.reconcile(w.self, 0, w.phase);
    q.tick({ x: -1, y: 0, action: false }, 1, 0);
    expect(q.view(50)!.x).toBeCloseTo(w.self.x, 1);
  });
  test("숨기 단계의 술래와 날아가는 사람은 예측하지 않는다", () => {
    const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
    const v = viewFor(g, "s"), p = new Predictor();
    p.reconcile(v.self, 0, v.phase);
    p.tick({ x: 1, y: 0, action: false }, 1, 0);
    expect(p.view(50)!.x).toBe(v.self.x);
    g.hiders[0]!.status = "flying";
    const h = viewFor(g, "h"), q = new Predictor();
    q.reconcile(h.self, 0, h.phase);
    q.tick({ x: 1, y: 0, action: false }, 1, 0);
    expect(q.view(50)!.x).toBe(h.self.x);
  });
});

describe("다른 사람은 약 100ms 늦게 부드럽게", () => {
  const at = (id: string, x: number) => ({ id, role: "hider" as const, x, y: 0, angle: 0, size: 0 });
  test("도착 간격이 들쭉날쭉해도 일정한 속도로 움직인다", () => {
    const t = new Timeline(), late = [0, 30, 5, 40, 10, 0, 35, 20], xs: number[] = [];
    const arrivals = Array.from({ length: 60 }, (_, i) => ({ ms: i * 50 + 75 + late[i % 8]!, tick: i }));
    for (let ms = 0; ms < 2900; ms += 10) {
      for (const a of arrivals.filter((q) => q.ms > ms - 10 && q.ms <= ms)) t.push(a.tick, [at("a", a.tick * 10)], ms);
      const p = t.sample(ms)[0];
      if (p && ms > 800) xs.push(p.x);
    }
    for (let i = 1; i < xs.length; i++) { expect(xs[i]! - xs[i - 1]!).toBeGreaterThan(1); expect(xs[i]! - xs[i - 1]!).toBeLessThan(3); }
  });
  test("시야에서 사라진 사람은 남겨 두지 않고, 새로 보인 사람은 엉뚱한 곳에서 끌려오지 않는다", () => {
    const t = new Timeline();
    t.push(0, [at("a", 0)], 0); t.push(1, [], 50); t.push(2, [at("a", 500)], 100); t.push(3, [at("a", 510)], 150);
    expect(t.sample(120).map((p) => p.x)).toEqual([0]);
    expect(t.sample(170)).toEqual([]);
    expect(t.sample(200)[0]!.x).toBe(500);
  });
  test("소식이 끊기면 마지막 위치에 멈춘다", () => {
    const t = new Timeline();
    t.push(0, [at("a", 0)], 0); t.push(1, [at("a", 10)], 50);
    expect(t.sample(5000)[0]!.x).toBe(10);
  });
});
