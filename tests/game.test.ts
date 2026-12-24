import { describe, expect, test } from "vitest";
import {
  CONFIG, COVERS, DT, SIZE, SOLIDS, bodyRadius, createGame, isInsideCover, stepGame,
  type GameState, type Input,
} from "../packages/game/src/index.ts";

const idle: Input = { x: 0, y: 0, action: false };
const act: Input = { x: 0, y: 0, action: true };
const go = (x: number, y: number, action = false): Input => ({ x, y, action });

function run(g: GameState, seconds: number, inputs: Record<string, Input> = {}) {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepGame(g, inputs);
}
/** 찾기 단계로 넘긴 뒤 원하는 위치에 세운다. 술래는 기본으로 멀리 둔다. */
function seeking(h: { x: number; y: number; z?: number }, s = { x: 460, y: 60, angle: 0 }) {
  const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
  run(g, CONFIG.hideSeconds);
  expect(g.phase).toBe("seeking");
  Object.assign(g.hiders[0]!, { z: 0, ...h });
  Object.assign(g.seeker, s);
  return { g, h: g.hiders[0]!, s: g.seeker };
}
const TABLE = COVERS.find((c) => c.kind === "table")!;
const BED = COVERS.find((c) => c.kind === "bed" && c.x === 282)!;
const OPEN = { x: 250, y: 440 };

describe("단계", () => {
  test("숨기 10초 뒤 찾기가 시작된다", () => {
    const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
    run(g, 9.95);
    expect(g.phase).toBe("hiding");
    run(g, 0.05);
    expect(g.phase).toBe("seeking");
  });
  test("숨기 단계에는 술래가 움직이지 못하고 몸도 부풀지 않는다", () => {
    const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
    const { x, y } = g.seeker;
    run(g, 5, { s: go(1, 0, true) });
    expect([g.seeker.x, g.seeker.y, g.seeker.needles]).toEqual([x, y, 5]);
    expect(g.hiders[0]!.z).toBe(0);
  });
  test("찾기 60초를 버티면 숨는 사람이 이긴다", () => {
    const { g } = seeking({ x: TABLE.x, y: TABLE.y });
    run(g, 59.95);
    expect(g.phase).toBe("seeking");
    run(g, 0.05);
    expect(g.phase).toBe("round_result");
    expect(g.result).toMatchObject({ winner: "hider", seconds: 60 });
  });
  test("모두 잡히면 날아가는 2.3초 뒤 일찍 끝나고 술래가 이긴다", () => {
    const { g, h } = seeking(OPEN, { x: OPEN.x - 30, y: OPEN.y, angle: 0 });
    run(g, DT);
    expect(h.status).toBe("flying");
    run(g, 2.2);
    expect(g.phase).toBe("seeking");
    run(g, 0.15);
    expect(g.phase).toBe("round_result");
    expect(h.status).toBe("ghost");
    expect(g.result!.winner).toBe("seeker");
    expect(g.result!.seconds).toBeLessThan(1);
  });
  test("종료 직전에 잡혀도 날아가는 동안 승패가 뒤집히지 않는다", () => {
    const { g, h } = seeking({ x: TABLE.x, y: TABLE.y });
    run(g, 59.5);
    Object.assign(h, { ...OPEN, z: 0 });
    Object.assign(g.seeker, { x: OPEN.x - 30, y: OPEN.y, angle: 0 });
    run(g, 3);
    expect(g.result!.winner).toBe("seeker");
  });
});

describe("부풀기와 바람 빼기", () => {
  test("가만히 있으면 초당 0.085 부푼다", () => {
    const { g, h } = seeking({ x: BED.x, y: BED.y });
    run(g, 4);
    expect(h.z).toBeCloseTo(0.34, 5);
  });
  test("움직이면 초당 0.03 부푼다", () => {
    const { g, h } = seeking({ x: 220, y: 440 });
    run(g, 1, { h: go(1, 0) });
    expect(h.z).toBeCloseTo(0.03, 5);
  });
  test("벽을 밀기만 하는 것은 움직인 것으로 치지 않는다", () => {
    const { g, h } = seeking({ x: 300, y: 60 });
    run(g, 1, { h: go(0, -1) });
    const before = h.z;
    run(g, 1, { h: go(0, -1) });
    expect(h.z - before).toBeCloseTo(0.085, 5);
  });
  test("바람을 빼면 초당 0.8 줄어든다", () => {
    const { g, h } = seeking({ x: BED.x, y: BED.y, z: 0.9 });
    run(g, 0.5, { h: act });
    expect(h.z).toBeCloseTo(0.5, 5);
  });
  test("바람을 빼는 동안 약 0.28초마다 소리가 난다", () => {
    const { g } = seeking({ x: BED.x, y: BED.y, z: 0.95 });
    let n = 0;
    for (let i = 0; i < 20; i++) { stepGame(g, { h: act }); n += g.noises.length; }
    expect(n).toBe(4);
  });
  test("소리 반경은 60 + 520 × z^1.5", () => {
    const { g } = seeking({ x: BED.x, y: BED.y, z: 0.64 });
    stepGame(g, { h: act });
    expect(g.noises[0]!.radius).toBeCloseTo(60 + 520 * 0.512, 5);
  });
  test("버튼을 짧게 끊어 눌러도 소리 없이 바람을 뺄 수 없다", () => {
    const { g, h } = seeking({ x: BED.x, y: BED.y, z: 0.5 });
    run(g, 0.5);
    stepGame(g, { h: act });
    expect(g.noises).toHaveLength(1);
    run(g, 0.3);
    const z = h.z;
    stepGame(g, { h: act });
    expect(h.z).toBeLessThan(z);
    expect(g.noises).toHaveLength(1);
  });
  test("버튼을 계속 눌러 크기 0으로 버텨도 소리가 계속 난다", () => {
    const { g } = seeking({ x: BED.x, y: BED.y });
    let n = 0;
    for (let i = 0; i < 60; i++) { stepGame(g, { h: act }); n += g.noises.length; }
    expect(n).toBeGreaterThanOrEqual(8);
  });
  test("클수록 느리다: 195 - 95z", () => {
    const { g, h } = seeking({ x: 220, y: 440, z: 0.5 });
    stepGame(g, { h: go(1, 0) });
    expect(h.x - 220).toBeCloseTo((195 - 95 * 0.5) * DT, 5);
  });
  test("입력 벡터가 길어도 더 빨라지지 않는다", () => {
    const { g, h } = seeking({ x: 220, y: 440 });
    stepGame(g, { h: go(30, 0) });
    expect(h.x - 220).toBeCloseTo(195 * DT, 5);
  });
});

describe("떠오르기", () => {
  test("크기 1이면 떠오르고 0.6 밑으로 빼면 내려온다", () => {
    const { g, h } = seeking({ x: BED.x, y: BED.y, z: 0.999 });
    stepGame(g, {});
    expect(h.floating).toBe(true);
    run(g, 0.5, { h: act });
    expect(h.z).toBeCloseTo(0.6, 5);
    expect(h.floating).toBe(true);
    stepGame(g, { h: act });
    expect(h.floating).toBe(false);
  });
  test("떠 있으면 이동 속도가 35%다", () => {
    const { g, h } = seeking({ x: 250, y: 440, z: 1 });
    stepGame(g, {});
    const free = structuredClone(g);
    const x = h.x;
    stepGame(free, {});
    stepGame(g, { h: go(1, 0) });
    expect(h.x - free.hiders[0]!.x).toBeCloseTo((195 - 95) * 0.35 * DT, 3);
    expect(x).toBeGreaterThan(0);
  });
});

describe("충돌", () => {
  test("숨는 사람은 벽을 통과하지 못하고 숨을 곳에는 들어간다", () => {
    const wall = SOLIDS.find((r) => r.kind === "wall")!;
    const { g, h } = seeking({ x: wall.x - 60, y: wall.y + 100 });
    run(g, 2, { h: go(1, 0) });
    expect(h.x).toBeLessThanOrEqual(wall.x - bodyRadius(h.z) + 0.01);
    const b = seeking({ x: BED.x, y: BED.y - 80 });
    run(b.g, 0.4, { h: go(0, 1) });
    expect(isInsideCover(b.h.x, b.h.y, BED)).toBe(true);
  });
  test("술래는 숨을 곳 밑으로 들어가지 못한다", () => {
    const { g, s } = seeking({ x: 700, y: 760 }, { x: BED.x, y: BED.y - 90, angle: 0 });
    run(g, 2, { s: go(0, 1) });
    expect(s.y).toBeLessThanOrEqual(BED.y - BED.h / 2 - CONFIG.seekerRadius + 0.01);
  });
  test("아무렇게나 움직여도 큰 가구 안이나 맵 밖으로 나가지 않는다", () => {
    for (let seed = 1; seed <= 15; seed++) {
      const g = createGame({ seed, seekerId: "s", hiderIds: ["h"], config: { ...CONFIG, touchReach: -999 } });
      let r = seed * 7919;
      const rnd = () => ((r = (r * 48271) % 2147483647) / 2147483647) * 2 - 1;
      let hi = idle, si = idle;
      for (let i = 0; i < 1300; i++) {
        if (i % 12 === 0) { hi = go(rnd(), rnd(), rnd() > 0.7); si = go(rnd(), rnd()); }
        stepGame(g, { h: hi, s: si });
        for (const p of [g.hiders[0]!, g.seeker]) {
          const out = !(p.x >= 0 && p.x <= SIZE && p.y >= 0 && p.y <= SIZE)
            || SOLIDS.some((q) => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h);
          if (out) expect.fail(`seed ${seed} tick ${g.tick}: ${p.id} (${p.x}, ${p.y})`);
        }
      }
    }
  });
  test("술래가 걸어서 모든 숨을 곳에 바늘이 닿는 자리까지 갈 수 있다", () => {
    const r = CONFIG.seekerRadius, step = 5, key = (x: number, y: number) => `${x},${y}`;
    const free = (x: number, y: number) =>
      x >= r && y >= r && x <= SIZE - r && y <= SIZE - r &&
      !SOLIDS.some((q) => Math.hypot(x - Math.max(q.x, Math.min(q.x + q.w, x)), y - Math.max(q.y, Math.min(q.y + q.h, y))) < r) &&
      !COVERS.some((c) => c.round ? Math.hypot(x - c.x, y - c.y) < c.w / 2 + r
        : Math.hypot(Math.max(0, Math.abs(x - c.x) - c.w / 2), Math.max(0, Math.abs(y - c.y) - c.h / 2)) < r);
    const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
    const queue: [number, number][] = [[g.seeker.x, g.seeker.y]], seen = new Set([key(g.seeker.x, g.seeker.y)]);
    for (const [x, y] of queue) for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
      const nx = x + dx, ny = y + dy;
      if (!seen.has(key(nx, ny)) && free(nx, ny)) { seen.add(key(nx, ny)); queue.push([nx, ny]); }
    }
    for (const c of COVERS)
      expect(Math.min(...queue.map(([x, y]) => Math.hypot(x - c.x, y - c.y))), c.kind).toBeLessThan(CONFIG.pokeReach + bodyRadius(0));
  });
});

describe("술래", () => {
  test("속도는 170이고 움직이는 쪽을 바라본다", () => {
    const { g, s } = seeking({ x: 700, y: 760 }, { x: 220, y: 440, angle: 0 });
    stepGame(g, { s: go(1, 0) });
    expect(s.x - 220).toBeCloseTo(170 * DT, 5);
    run(g, 0.5, { s: go(0, 1) });
    expect(s.angle).toBeCloseTo(Math.PI / 2, 2);
  });
  test("가구 밑에 완전히 숨은 사람도 바늘로 찌르면 잡히고 바늘은 줄지 않는다", () => {
    const { g, h, s } = seeking({ x: BED.x, y: BED.y }, { x: BED.x, y: BED.y - 67, angle: Math.PI / 2 });
    stepGame(g, { s: act });
    expect(h.status).toBe("flying");
    expect(s.needles).toBe(5);
  });
  test("빗나가면 바늘을 하나 잃고 0.7초 멈춘다", () => {
    const { g, s } = seeking({ x: 700, y: 760 }, { x: 220, y: 440, angle: 0 });
    stepGame(g, { s: act });
    expect(s.needles).toBe(4);
    run(g, 0.65, { s: go(1, 0) });
    expect(s.x).toBe(220);
    run(g, 0.1, { s: go(1, 0) });
    expect(s.x).toBeGreaterThan(220);
  });
  test("재사용 1.2초 전에는 다시 찌를 수 없다", () => {
    const { g, s } = seeking({ x: 700, y: 760 }, { x: 220, y: 440, angle: 0 });
    stepGame(g, { s: act });
    run(g, 1.1);
    stepGame(g, { s: act });
    expect(s.needles).toBe(4);
    run(g, 0.1);
    stepGame(g, { s: act });
    expect(s.needles).toBe(3);
  });
  test("버튼을 누르고 있어도 한 번만 찌른다", () => {
    const { g, s } = seeking({ x: 700, y: 760 }, { x: 220, y: 440, angle: 0 });
    run(g, 5, { s: act });
    expect(s.needles).toBe(4);
  });
  test("바늘이 0개면 숨은 사람을 찌를 수 없다", () => {
    const { g, h, s } = seeking({ x: BED.x, y: BED.y }, { x: BED.x, y: BED.y - 67, angle: Math.PI / 2 });
    s.needles = 0;
    stepGame(g, { s: act });
    expect(h.status).toBe("alive");
    expect(s.needles).toBe(0);
  });
  test("뒤에 있는 사람과 벽 너머 사람은 찌를 수 없다", () => {
    const a = seeking({ x: BED.x, y: BED.y }, { x: BED.x, y: BED.y - 67, angle: -Math.PI / 2 });
    stepGame(a.g, { s: act });
    expect(a.h.status).toBe("alive");
    // 거실 벽(x 400~440) 양쪽
    const b = seeking({ x: 456, y: 260 }, { x: 378, y: 260, angle: 0 });
    stepGame(b.g, { s: act });
    expect(b.h.status).toBe("alive");
  });
  test("바늘이 없어도 보이는 사람에게 닿으면 잡는다", () => {
    const { g, h, s } = seeking(OPEN, { x: OPEN.x - 33, y: OPEN.y, angle: 0 });
    s.needles = 0;
    stepGame(g, {});
    expect(h.status).toBe("flying");
  });
  test("가구 밑에 완전히 숨은 사람은 닿아도 잡히지 않는다", () => {
    const y = BED.y - BED.h / 2;
    const { g, h, s } = seeking({ x: BED.x, y: y + 14.5 }, { x: BED.x, y: y - 16, angle: Math.PI / 2 });
    s.needles = 0;
    stepGame(g, {});
    expect(Math.hypot(h.x - s.x, h.y - s.y)).toBeLessThan(CONFIG.seekerRadius + 14 + CONFIG.touchReach);
    expect(h.status).toBe("alive");
  });
});

test("같은 시드와 입력이면 결과가 같다", () => {
  const play = () => {
    const g = createGame({ seed: 42, seekerId: "s", hiderIds: ["h", "k"] });
    for (let i = 0; i < 1500; i++)
      stepGame(g, { h: go(Math.sin(i / 9), Math.cos(i / 13), i % 50 < 8), k: go(Math.cos(i / 20), 0), s: go(Math.sin(i / 30), Math.cos(i / 25), i % 90 === 0) });
    return JSON.stringify(g);
  };
  expect(play()).toBe(play());
});
