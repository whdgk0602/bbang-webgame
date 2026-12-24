import { TICK_RATE } from "./config.ts";
import type { GameState } from "./game.ts";

/** 한 사람의 기록. held 가장 길게 참은 초, loud 가장 크게 뀐 크기(%), fast 잡힐 때까지 걸린 초 */
export interface Stats { held: number; loud: number; fast: number | null }
export interface FunRecord { kind: "held" | "loud" | "fast"; ids: string[]; value: number }

const seconds = (ticks: number) => Math.round((ticks / TICK_RATE) * 10) / 10;

export function roundStats(g: GameState): Record<string, Stats> {
  return Object.fromEntries(g.hiders.map((h) => [h.id, {
    held: seconds(h.bestStreak), loud: Math.round(h.loudest * 100), fast: h.status === "alive" ? null : seconds(h.aliveTicks),
  }]));
}

export function betterStats(a: Stats | undefined, b: Stats): Stats {
  if (!a) return b;
  return {
    held: Math.max(a.held, b.held), loud: Math.max(a.loud, b.loud),
    fast: a.fast === null ? b.fast : b.fast === null ? a.fast : Math.min(a.fast, b.fast),
  };
}

/** 기록마다 가장 앞선 사람을 뽑는다. 동점은 함께 올리고, 아무도 하지 않은 것은 뺀다. */
export function pickRecords(stats: Record<string, Stats>): FunRecord[] {
  const people = Object.entries(stats), out: FunRecord[] = [];
  const add = (kind: FunRecord["kind"], values: [string, number][], best: (...v: number[]) => number) => {
    if (!values.length) return;
    const value = best(...values.map(([, v]) => v));
    out.push({ kind, value, ids: values.filter(([, v]) => v === value).map(([id]) => id) });
  };
  add("held", people.filter(([, s]) => s.held > 0).map(([id, s]) => [id, s.held]), Math.max);
  add("loud", people.filter(([, s]) => s.loud > 0).map(([id, s]) => [id, s.loud]), Math.max);
  add("fast", people.flatMap(([id, s]) => (s.fast === null ? [] : [[id, s.fast] as [string, number]])), Math.min);
  return out;
}
