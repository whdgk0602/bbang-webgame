import { expect, test } from "vitest";
import { Effects } from "../apps/web/src/effects.ts";
import type { PlayerView } from "../packages/game/src/index.ts";

const flyer = (x: number, flying = true): PlayerView => ({ id: "a", role: "hider", x, y: 100, angle: 0, size: 0.6, flying });

test("날아가는 동안 바람이 뒤에 남고, 끝나면 모두 사라진다", () => {
  const fx = new Effects();
  for (let t = 0; t < 1000; t += 16) fx.trail([flyer(100 + t)], t);
  expect(fx.puffs.length).toBeGreaterThan(5);
  expect(Math.max(...fx.puffs.map((p) => p.x))).toBeLessThanOrEqual(1100);
  fx.trail([flyer(1100, false)], 5000);
  expect(fx.puffs).toEqual([]);
});
test("날지 않는 사람은 바람을 남기지 않는다", () => {
  const fx = new Effects();
  for (let t = 0; t < 1000; t += 16) fx.trail([flyer(100, false)], t);
  expect(fx.puffs).toEqual([]);
});
test("일곱 명이 한꺼번에 날아도 바람은 정해진 수를 넘지 않는다", () => {
  const fx = new Effects();
  for (let t = 0; t < 3000; t += 16) fx.trail(Array.from({ length: 7 }, (_, i) => ({ ...flyer(t), id: `p${i}` })), t);
  expect(fx.puffs.length).toBeLessThanOrEqual(150);
});
test("찔리면 화면이 잠깐 흔들리고 곧 멈춘다. 움직임 줄이기를 켰으면 흔들지 않는다", () => {
  const fx = new Effects();
  fx.pop(100, 100, 1000);
  expect(Math.hypot(...fx.shake(1010))).toBeGreaterThan(0);
  expect(fx.shake(1500)).toEqual([0, 0]);
  const calm = new Effects(true);
  calm.pop(100, 100, 1000);
  expect(calm.shake(1010)).toEqual([0, 0]);
});
