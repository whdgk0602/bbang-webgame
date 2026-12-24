import type { PlayerView } from "../../../packages/game/src/index.ts";

export interface Puff { x: number; y: number; born: number; size: number }
export const PUFF_MS = 700, POP_MS = 450;
const EVERY_MS = 35, MAX_PUFFS = 150, SHAKE_MS = 320, SHAKE_PX = 12;

/** 화면에만 있는 연출. 규칙에는 영향을 주지 않는다. */
export class Effects {
  puffs: Puff[] = [];
  pops: { x: number; y: number; born: number }[] = [];
  #last = new Map<string, number>();
  readonly #calm: boolean;
  /** calm: 기기에서 움직임 줄이기를 켠 경우 */
  constructor(calm = false) { this.#calm = calm; }

  clear() {
    this.puffs = [];
    this.pops = [];
    this.#last.clear();
  }

  /** 날아가는 사람 뒤에 바람을 남긴다. */
  trail(players: PlayerView[], now: number) {
    this.puffs = this.puffs.filter((p) => now - p.born < PUFF_MS);
    this.pops = this.pops.filter((p) => now - p.born < POP_MS);
    for (const p of players) {
      if (!p.flying || now - (this.#last.get(p.id) ?? -1e9) < EVERY_MS) continue;
      this.#last.set(p.id, now);
      this.puffs.push({ x: p.x, y: p.y, born: now, size: 8 + (p.size ?? 0) * 14 });
    }
    if (this.puffs.length > MAX_PUFFS) this.puffs.splice(0, this.puffs.length - MAX_PUFFS);
  }

  /** 바늘에 찔리거나 잡힌 순간 */
  pop(x: number, y: number, now: number) { this.pops.push({ x, y, born: now }); }

  /** 화면을 흔들 거리(px) */
  shake(now: number): [number, number] {
    const at = this.pops.at(-1)?.born, k = at === undefined ? 1 : (now - at) / SHAKE_MS;
    if (this.#calm || k >= 1) return [0, 0];
    const d = SHAKE_PX * (1 - k) ** 2;
    return [Math.cos(now / 11) * d, Math.sin(now / 8) * d];
  }
}
