import { isTooCloseToHaunt, type GameEvent, type GameState, type Hider, type RoundPhase } from "./game.ts";
import { canSee } from "./vision.ts";

export interface PlayerView {
  id: string;
  role: "hider" | "seeker" | "ghost";
  x: number;
  y: number;
  angle: number;
  size?: number;
  floating?: boolean;
  flying?: boolean;
  /** 빗나가서 멈춘 술래 */
  stunned?: boolean;
}
export interface GameView {
  tick: number;
  phase: RoundPhase;
  endsAtTick?: number;
  self: PlayerView;
  visiblePlayers: PlayerView[];
  noises: { id: string; x: number; y: number; radius: number }[];
  events: GameEvent[];
  aliveCount: number;
  needles: number;
  /** 술래에게만 보낸다. 다시 찌를 수 있을 때까지 남은 초 */
  pokeIn?: number;
  /** 유령에게만 보낸다. 가짜 소리를 낼 수 있는지 */
  haunt?: { readyIn: number; tooClose: boolean };
}

const round = (v: number, k = 10) => Math.round(v * k) / k;

const hiderView = (h: Hider): PlayerView => ({
  id: h.id, role: h.status === "ghost" ? "ghost" : "hider",
  x: round(h.x), y: round(h.y), angle: round(h.angle, 100), size: round(h.z, 1000),
  floating: h.floating, flying: h.status === "flying",
});

/**
 * 한 사람에게 보내도 되는 정보만 고른다.
 * 술래에게는 시야에 걸린 사람과 들리는 소리만 넣는다. 이 함수 밖에서 GameState를 내보내지 않는다.
 */
export function viewFor(g: GameState, playerId: string): GameView {
  const s = g.seeker, isSeeker = playerId === s.id;
  const seekerView: PlayerView = { id: s.id, role: "seeker", x: round(s.x), y: round(s.y), angle: round(s.angle, 100), stunned: s.stun > 1e-9 };
  const me = g.hiders.find((h) => h.id === playerId);
  if (!isSeeker && !me) throw new Error(`unknown player ${playerId}`);

  const visible = g.hiders.filter((h) => {
    if (h === me || (isSeeker && h.status === "ghost")) return false;
    if (!isSeeker || h.status === "flying") return true;
    return g.phase !== "hiding" && canSee(s, h, g.config);
  });
  const heard = g.noises.filter((n) => !isSeeker || Math.hypot(n.x - s.x, n.y - s.y) <= n.radius);

  return {
    tick: g.tick,
    phase: g.phase,
    // 모두 잡혀 끝나길 기다리는 동안에는 시계를 멈춘다.
    ...(g.result || g.phase === "lobby" ? {} : { endsAtTick: g.endsAtTick }),
    self: me ? hiderView(me) : seekerView,
    visiblePlayers: [...(isSeeker || g.phase === "lobby" ? [] : [seekerView]), ...visible.map(hiderView)],
    // 전체 소리 수를 짐작할 수 없도록 들리는 것끼리만 번호를 매긴다.
    noises: heard.map((n, i) => ({ id: `${g.tick}-${i}`, x: round(n.x), y: round(n.y), radius: round(n.radius) })),
    events: g.events,
    aliveCount: g.hiders.filter((h) => h.status === "alive").length,
    needles: s.needles,
    ...(isSeeker ? { pokeIn: round(s.pokeIn, 100) } : {}),
    ...(me?.status === "ghost" ? { haunt: { readyIn: round(me.hauntIn, 100), tooClose: isTooCloseToHaunt(g, me) } } : {}),
  };
}
