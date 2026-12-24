import type { PlayerView } from "../../../packages/game/src/index.ts";

/** 초당 20번 오는 위치를 부드럽게 잇는다. 직전 스냅샷에 없던 사람은 받은 위치 그대로 그린다. */
export function between(prev: PlayerView | undefined, next: PlayerView, k: number): PlayerView {
  if (!prev) return next;
  const mix = (a: number, b: number) => a + (b - a) * k;
  const turn = Math.atan2(Math.sin(next.angle - prev.angle), Math.cos(next.angle - prev.angle));
  return {
    ...next, x: mix(prev.x, next.x), y: mix(prev.y, next.y), angle: prev.angle + turn * k,
    ...(next.size === undefined ? {} : { size: mix(prev.size ?? next.size, next.size) }),
  };
}
