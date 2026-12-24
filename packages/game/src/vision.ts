import { type GameConfig } from "./config.ts";
import { isInsideCover, isLineClear, type Point } from "./geometry.ts";
import { COVERS } from "./map.ts";

const SAMPLES = 24;

export const bodyRadius = (z: number, cfg: Pick<GameConfig, "radiusBase" | "radiusPerSize">) =>
  cfg.radiusBase + z * cfg.radiusPerSize;

/** -π ~ π로 맞춘 각도 차이 */
export function angleDiff(to: number, from: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

/** 몸 가장자리 중 한 점이라도 가구 밖으로 나와 시야에 걸리면 보인다. */
export function canSee(
  seeker: Point & { angle: number },
  hider: Point & { z: number; floating: boolean },
  cfg: GameConfig,
): boolean {
  const distance = Math.hypot(hider.x - seeker.x, hider.y - seeker.y);
  if (hider.floating) return distance < cfg.floatingViewDistance;
  const r = bodyRadius(hider.z, cfg);
  if (distance > cfg.viewDistance + r) return false;
  for (let i = 0; i < SAMPLES; i++) {
    const a = (i / SAMPLES) * Math.PI * 2;
    const p = { x: hider.x + Math.cos(a) * r, y: hider.y + Math.sin(a) * r };
    const d = Math.hypot(p.x - seeker.x, p.y - seeker.y);
    const facing = Math.abs(angleDiff(Math.atan2(p.y - seeker.y, p.x - seeker.x), seeker.angle));
    if (d > cfg.viewDistance || (facing > cfg.viewHalfAngle && d > cfg.nearSense)) continue;
    if (COVERS.some((c) => isInsideCover(p.x, p.y, c)) || !isLineClear(seeker, p)) continue;
    return true;
  }
  return false;
}
