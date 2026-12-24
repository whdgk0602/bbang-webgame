import { botInput, newMind, newSeekerMind, seekerInput, type BotMind, type SeekerMind } from "./bot.ts";
import { CONFIG, TICK_RATE, type GameConfig } from "./config.ts";
import { createGame, random, scoreRound, stepGame, type GameState, type Input } from "./game.ts";
import { betterStats, pickRecords, roundStats, type FunRecord, type Stats } from "./records.ts";
import { viewFor } from "./view.ts";

export interface MatchPlayer { id: string; bot: boolean; total: number }
export type MatchEvent = "round_start" | "round_over" | "final";
export interface RoundSummary {
  seekerId: string;
  seconds: number;
  rows: { id: string; gained: number; total: number; caught: boolean }[];
  records: FunRecord[];
}

/** 여러 라운드로 이루어진 한 게임. 술래 순서와 점수, 컴퓨터 친구를 맡는다. */
export class Match {
  readonly players: MatchPlayer[];
  game!: GameState;
  round = 0;
  lastRound: RoundSummary | null = null;
  #order: string[];
  #config: GameConfig;
  #rng: { rng: number };
  #minds = new Map<string, BotMind>();
  #seekerMind!: SeekerMind;
  /** 연결이 잠시 끊겨 컴퓨터가 대신하는 사람 */
  #away = new Set<string>();
  #best: Record<string, Stats> = {};
  /** 결과 화면이 끝날 때까지 남은 틱. 라운드 진행 중이면 null */
  #rest: number | null = null;

  constructor(o: { seed: number; humans: string[]; config?: GameConfig }) {
    this.#config = o.config ?? CONFIG;
    this.#rng = { rng: o.seed >>> 0 };
    this.players = o.humans.map((id) => ({ id, bot: false, total: 0 }));
    for (let i = 1; this.players.length < this.#config.minPlayers; i++) this.players.push({ id: `bot${i}`, bot: true, total: 0 });
    const order = [...o.humans];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random(this.#rng) * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    this.#order = order.slice(0, this.#config.maxRounds);
    this.#startRound();
  }

  get seekerId() { return this.#order[this.round]!; }
  get totalRounds() { return this.#order.length; }

  /** 한 틱 진행한다. 화면을 바꿀 일이 생기면 알려준다. */
  step(inputs: Record<string, Input>): MatchEvent | null {
    if (this.#rest !== null) {
      if (--this.#rest > 0) return null;
      if (this.round + 1 >= this.#order.length) return "final";
      this.round++;
      this.#startRound();
      return "round_start";
    }
    const g = this.game, all = { ...inputs };
    for (const h of g.hiders) if (this.#automatic(h.id)) {
      let mind = this.#minds.get(h.id);
      if (!mind) this.#minds.set(h.id, (mind = newMind(this.#seed())));
      all[h.id] = botInput(g, h, mind);
    }
    if (this.#automatic(this.seekerId)) all[this.seekerId] = seekerInput(viewFor(g, this.seekerId), this.#seekerMind, this.#config);
    stepGame(g, all);
    if (g.phase !== "round_result") return null;
    this.#finishRound();
    return "round_over";
  }

  /** 나간 사람의 자리를 컴퓨터가 이어받는다. 남은 술래 차례에서는 뺀다. */
  replaceWithBot(id: string) {
    const p = this.players.find((q) => q.id === id);
    if (!p || p.bot) return;
    p.bot = true;
    this.#away.delete(id);
    this.#order = this.#order.filter((q, i) => i <= this.round || q !== id);
  }

  /** 연결이 끊긴 동안 컴퓨터가 대신한다. 술래 차례와 점수는 그대로 둔다. */
  setAway(id: string, away: boolean) {
    if (away) this.#away.add(id);
    else { this.#away.delete(id); this.#minds.delete(id); }
  }

  /** 라운드 결과를 보여주는 중이면 true */
  get resting() { return this.#rest !== null; }

  /** 사람만 순위에 넣는다. 동점은 같은 순위다. */
  ranking() {
    const people = this.players.filter((p) => !p.bot).sort((a, b) => b.total - a.total);
    return people.map((p) => ({ id: p.id, total: p.total, rank: 1 + people.filter((q) => q.total > p.total).length }));
  }

  /** 게임 전체에서 가장 앞선 기록 */
  records() { return this.#pick(this.#best); }

  /** 컴퓨터 친구는 순위처럼 기록에도 넣지 않는다. */
  #pick(stats: Record<string, Stats>) {
    return pickRecords(Object.fromEntries(Object.entries(stats).filter(([id]) => this.players.some((p) => p.id === id && !p.bot))));
  }
  #automatic(id: string) { return this.#away.has(id) || this.players.some((p) => p.id === id && p.bot); }
  #seed() { return Math.floor(random(this.#rng) * 2 ** 32); }

  #startRound() {
    this.#rest = null;
    const hiderIds = this.players.map((p) => p.id).filter((id) => id !== this.seekerId);
    this.game = createGame({ seed: this.#seed(), seekerId: this.seekerId, hiderIds, config: this.#config });
    this.#minds.clear();
    this.#seekerMind = newSeekerMind(this.#seed());
  }

  #finishRound() {
    const g = this.game, gained = scoreRound(g);
    for (const p of this.players) p.total += gained[p.id] ?? 0;
    const stats = roundStats(g);
    for (const [id, s] of Object.entries(stats)) this.#best[id] = betterStats(this.#best[id], s);
    this.lastRound = {
      seekerId: this.seekerId, seconds: g.result?.seconds ?? 0,
      rows: this.players.map((p) => ({
        id: p.id, gained: gained[p.id] ?? 0, total: p.total,
        caught: g.hiders.some((h) => h.id === p.id && h.status !== "alive"),
      })),
      records: this.#pick(stats),
    };
    this.#rest = Math.round(this.#config.resultSeconds * TICK_RATE);
  }
}
