import { DT, type PlayerView } from "../../../packages/game/src/index.ts";
import { between } from "./interpolate.ts";

const TICK_MS = DT * 1000;
const DELAY_MS = 100;

/** 다른 사람을 약 100ms 늦게 그려서, 메시지가 들쭉날쭉 와도 부드럽게 움직이게 한다. */
export class Timeline {
  #frames: { tick: number; players: PlayerView[] }[] = [];
  /** 0번 틱이 도착했을 시각. 가장 빨리 온 메시지를 기준으로 삼는다. */
  #zero: number | null = null;

  reset() {
    this.#frames = [];
    this.#zero = null;
  }

  push(tick: number, players: PlayerView[], now: number) {
    const zero = now - tick * TICK_MS;
    // 네트워크가 계속 느려지면 기준도 천천히 따라간다.
    this.#zero = this.#zero === null ? zero : Math.min(zero, this.#zero + 0.5);
    this.#frames.push({ tick, players });
    if (this.#frames.length > 40) this.#frames.shift();
  }

  sample(now: number): PlayerView[] {
    if (this.#zero === null || !this.#frames.length) return [];
    const t = (now - DELAY_MS - this.#zero) / TICK_MS;
    let i = this.#frames.length - 1;
    while (i > 0 && this.#frames[i]!.tick > t) i--;
    const a = this.#frames[i]!, b = this.#frames[i + 1];
    if (!b || t <= a.tick) return a.players;
    const k = (t - a.tick) / (b.tick - a.tick);
    return a.players.map((p) => {
      const next = b.players.find((q) => q.id === p.id);
      return next ? between(p, next, k) : p;
    });
  }
}
