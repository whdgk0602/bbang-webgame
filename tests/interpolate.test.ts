import { expect, test } from "vitest";
import { between } from "../apps/web/src/interpolate.ts";
const p = (x: number, angle = 0, size = 0) => ({ id: "h", role: "hider" as const, x, y: 0, angle, size });

test("두 위치 사이를 비율대로 잇는다", () => {
  expect(between(p(0, 0, 0.2), p(10, 0, 0.4), 0.5)).toMatchObject({ x: 5, size: 0.30000000000000004 });
});
test("각도는 가까운 쪽으로 돈다", () => {
  expect(Math.abs(between(p(0, 3.1), p(0, -3.1), 0.5).angle)).toBeCloseTo(Math.PI, 5);
});
test("새로 보인 사람은 받은 위치에 바로 그린다", () => {
  expect(between(undefined, p(10), 0.1).x).toBe(10);
});
