import { expect, test } from "vitest";
import { CONFIG, COVERS, HIDER_SPAWN, SEEKER_SPAWN, SIZE, SOLIDS, isInsideCover } from "../packages/game/src/index.ts";

const boxes = [
  ...SOLIDS.map((r) => ({ name: `${r.kind} ${r.x},${r.y}`, x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h })),
  ...COVERS.map((c) => ({ name: `${c.kind} ${c.x},${c.y}`, x0: c.x - c.w / 2, y0: c.y - c.h / 2, x1: c.x + c.w / 2, y1: c.y + c.h / 2 })),
];

test("맵은 1200×1200이고 숨을 곳은 14개다", () => {
  expect([SIZE, COVERS.length]).toEqual([1200, 14]);
});
test("가구는 모두 맵 안에 있고 서로 겹치지 않는다", () => {
  for (const [i, a] of boxes.entries()) {
    expect(a.x0 >= 0 && a.y0 >= 0 && a.x1 <= SIZE && a.y1 <= SIZE, a.name).toBe(true);
    for (const b of boxes.slice(i + 1))
      expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, `${a.name} / ${b.name}`).toBe(false);
  }
});
test("시작 위치는 비어 있고 네 구역마다 숨을 곳이 3개 이상 있다", () => {
  for (const [p, r] of [[SEEKER_SPAWN, CONFIG.seekerRadius], [HIDER_SPAWN, 14]] as const) {
    expect(SOLIDS.some((q) => p.x > q.x - r && p.x < q.x + q.w + r && p.y > q.y - r && p.y < q.y + q.h + r)).toBe(false);
    expect(COVERS.some((c) => isInsideCover(p.x, p.y, c, r))).toBe(false);
  }
  for (const right of [false, true]) for (const down of [false, true])
    expect(COVERS.filter((c) => c.x > SIZE / 2 === right && c.y > SIZE / 2 === down).length, `${right} ${down}`).toBeGreaterThanOrEqual(3);
});
