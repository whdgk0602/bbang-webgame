/** 토큰 통. 초당 rate만큼 채워지고 burst까지 모아 쓸 수 있다. */
export class Bucket {
  #tokens: number;
  #at: number;
  readonly rate: number;
  readonly burst: number;
  constructor(rate: number, burst: number, now: number) {
    this.rate = rate;
    this.burst = burst;
    this.#tokens = burst;
    this.#at = now;
  }
  take(now: number): boolean {
    this.#refill(now);
    if (this.#tokens < 1) return false;
    this.#tokens--;
    return true;
  }
  isFull(now: number): boolean {
    this.#refill(now);
    return this.#tokens >= this.burst;
  }
  #refill(now: number) {
    this.#tokens = Math.min(this.burst, this.#tokens + ((now - this.#at) / 1000) * this.rate);
    this.#at = now;
  }
}
