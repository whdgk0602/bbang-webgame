import { CONFIG, DT, walkGhost, walkHider, walkSeeker, type Input, type PlayerView, type RoundPhase } from "../../../packages/game/src/index.ts";

interface Body { x: number; y: number; angle: number }
const TICK_MS = DT * 1000;

/**
 * 내 캐릭터를 서버 답을 기다리지 않고 먼저 움직인다.
 * 서버 위치가 오면 아직 반영되지 않은 입력을 그 위에 다시 적용하고, 어긋난 만큼은 화면에서 서서히 없앤다.
 */
export class Predictor {
  #pending: { seq: number; input: Input }[] = [];
  #self: PlayerView | null = null;
  #phase: RoundPhase = "lobby";
  #prev: Body | null = null;
  #cur: Body | null = null;
  #tickedAt = 0;
  #off = { x: 0, y: 0 };
  #viewedAt = 0;

  reset() {
    this.#pending = [];
    this.#self = this.#prev = this.#cur = null;
    this.#off = { x: 0, y: 0 };
  }

  /** 입력 하나를 한 틱만큼 적용한다. 서버에 보내는 입력과 같은 번호를 쓴다. */
  tick(input: Input, seq: number, now: number) {
    this.#pending.push({ seq, input });
    if (this.#pending.length > 40) this.#pending.shift(); // 2초 넘게 답이 없으면 더 앞서가지 않는다
    this.#tickedAt = now;
    if (!this.#cur) return;
    this.#prev = this.#cur;
    this.#cur = this.#walk(this.#cur, input);
  }

  reconcile(self: PlayerView, ackSeq: number, phase: RoundPhase) {
    this.#self = self;
    this.#phase = phase;
    this.#pending = this.#pending.filter((p) => p.seq > ackSeq);
    let next: Body = { x: self.x, y: self.y, angle: self.angle };
    for (const p of this.#pending) next = this.#walk(next, p.input);
    if (this.#cur && this.#prev) {
      const dx = next.x - this.#cur.x, dy = next.y - this.#cur.y;
      if (Math.hypot(dx, dy) < 150) {
        this.#prev = { x: this.#prev.x + dx, y: this.#prev.y + dy, angle: this.#prev.angle };
        this.#off = { x: this.#off.x - dx, y: this.#off.y - dy };
      } else {
        this.#prev = next;
        this.#off = { x: 0, y: 0 };
      }
    } else this.#prev = next;
    this.#cur = next;
  }

  /** 지금 화면에 그릴 위치 */
  view(now: number): Body | null {
    if (!this.#prev || !this.#cur) return null;
    const fade = Math.exp(-Math.max(0, now - this.#viewedAt) / 90);
    this.#viewedAt = now;
    this.#off = { x: this.#off.x * fade, y: this.#off.y * fade };
    const a = this.#prev, b = this.#cur, k = Math.max(0, Math.min(1, (now - this.#tickedAt) / TICK_MS));
    const turn = Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle));
    return { x: a.x + (b.x - a.x) * k + this.#off.x, y: a.y + (b.y - a.y) * k + this.#off.y, angle: a.angle + turn * k };
  }

  #walk(from: Body, input: Input): Body {
    const s = this.#self!, to = { ...from };
    if (s.role === "hider" && !s.flying) {
      const body = { ...to, z: s.size ?? 0, floating: !!s.floating };
      walkHider(body, input, CONFIG);
      return { x: body.x, y: body.y, angle: body.angle };
    }
    if (s.role === "ghost") walkGhost(to, input, CONFIG);
    if (s.role === "seeker" && this.#phase === "seeking" && !s.stunned) walkSeeker(to, input, CONFIG);
    return to;
  }
}
