import { expect, test } from "vitest";
import { CONFIG, SIZE } from "../packages/game/src/index.ts";
import { edgeMarker, lookAt } from "../apps/web/src/camera.ts";

const none = { top: 0, bottom: 0 };
const at = (c: ReturnType<typeof lookAt>, p: { x: number; y: number }) => ({ x: (p.x - c.x) * c.scale, y: (p.y - c.y) * c.scale });

test("맵 가운데서는 내 캐릭터가 화면 한가운데 온다", () => {
  const p = { x: 600, y: 500 }, s = at(lookAt(p, 1000, 700, none), p);
  expect(s.x).toBeCloseTo(500); expect(s.y).toBeCloseTo(350);
});
test("휴대폰과 PC 모두 술래의 시야 거리가 화면에 다 들어온다", () => {
  for (const [w, h] of [[390, 390], [1920, 1080], [1100, 720]] as const) {
    const c = lookAt({ x: 600, y: 600 }, w, h, none);
    expect(Math.min(w, h) / c.scale / 2).toBeGreaterThanOrEqual(CONFIG.viewDistance);
  }
});
test("조작 안내가 아래를 가려도 술래의 시야는 가려지지 않은 곳에 다 들어온다", () => {
  const p = { x: 600, y: 600 }, c = lookAt(p, 1100, 720, { top: 0, bottom: 100 });
  expect(at(c, { x: 600, y: 600 + CONFIG.viewDistance }).y).toBeLessThanOrEqual(620);
  expect(at(c, { x: 600, y: 600 - CONFIG.viewDistance }).y).toBeGreaterThanOrEqual(0);
});
test("맵 끝에서는 바깥을 비추지 않고 멈추며, 가리는 화면 요소만큼만 더 간다", () => {
  const c = lookAt({ x: 20, y: SIZE - 20 }, 700, 700, none);
  expect(c.x).toBe(0); expect(c.y + 700 / c.scale).toBeCloseTo(SIZE);
  const d = lookAt({ x: 20, y: SIZE - 20 }, 700, 700, { top: 0, bottom: 100 });
  expect(at(d, { x: 20, y: SIZE }).y).toBeCloseTo(600);
});
test("화면이 맵보다 넓으면 맵을 가운데 둔다", () => {
  const c = lookAt({ x: 20, y: 600 }, 2100, 700, none);
  expect(at(c, { x: SIZE / 2, y: 600 }).x).toBeCloseTo(1050);
});
test("아직 캐릭터가 없으면 맵 전체를 보여준다", () => {
  const c = lookAt(null, 800, 600, none);
  expect(at(c, { x: 600, y: 0 })).toEqual({ x: 400, y: 0 });
  expect(at(c, { x: 600, y: SIZE }).y).toBeCloseTo(600);
});
test("화면 밖의 것은 그 방향 가장자리에 표시하고, 화면 안의 것은 표시하지 않는다", () => {
  const c = lookAt({ x: 600, y: 600 }, 700, 700, none);
  expect(edgeMarker(c, 700, 700, { x: 650, y: 600 }, 30)).toBeNull();
  const m = edgeMarker(c, 700, 700, { x: 1150, y: 600 }, 30)!;
  expect(m.x).toBeCloseTo(670); expect(m.y).toBeCloseTo(350); expect(m.angle).toBeCloseTo(0);
});
