import { CONFIG, DT, type GameConfig } from "./config.ts";
import { random, type GameState, type Hider, type Input } from "./game.ts";
import { isInsideCover, isLineClear, type Point } from "./geometry.ts";
import { COVERS, SIZE, SOLIDS } from "./map.ts";
import type { GameView } from "./view.ts";
import { angleDiff, bodyRadius } from "./vision.ts";

/** 컴퓨터 친구의 생각. 사람과 똑같이 이동 방향과 버튼만 낸다. */
export interface BotMind { rng: number; cover: number; path: Point[]; limit: number; venting: boolean }

const CELL = 40, N = SIZE / CELL;
const center = (i: number): Point => ({ x: (i % N) * CELL + CELL / 2, y: Math.floor(i / N) * CELL + CELL / 2 });
const WALLS = Array.from({ length: N * N }, (_, i) => {
  const { x, y } = center(i);
  return SOLIDS.some((r) => x > r.x - 8 && x < r.x + r.w + 8 && y > r.y - 8 && y < r.y + r.h + 8);
});

/** 술래는 숨을 곳 밑으로 못 들어가므로 돌아가야 한다. */
const WALLS_AND_COVERS = WALLS.map((wall, i) => {
  const { x, y } = center(i);
  return wall || COVERS.some((c) => isInsideCover(x, y, c, CONFIG.seekerRadius + 1));
});

function nearestCell(p: Point, blocked: boolean[]): number {
  let best = 0, distance = Infinity;
  for (let i = 0; i < N * N; i++) {
    if (blocked[i]) continue;
    const c = center(i), d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < distance) { distance = d; best = i; }
  }
  return best;
}

/** 목적지에서 거꾸로 번져 나가 가장 짧은 칸 길을 찾는다. */
function findPath(from: Point, to: Point, blocked: boolean[]): Point[] {
  const start = nearestCell(from, blocked), goal = nearestCell(to, blocked), next = new Map([[goal, goal]]), queue = [goal];
  for (const i of queue) {
    if (i === start) break;
    const x = i % N, y = Math.floor(i / N);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      const j = ny * N + nx;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N || blocked[j] || next.has(j)) continue;
      next.set(j, i);
      queue.push(j);
    }
  }
  const path: Point[] = [];
  for (let i = start; next.has(i); i = next.get(i)!) {
    path.push(center(i));
    if (i === goal) break;
  }
  return path;
}

export const newMind = (seed: number): BotMind => ({ rng: seed >>> 0, cover: -1, path: [], limit: 0, venting: false });

/** 가끔은 끝까지 참다가 떠오른다. */
const nextLimit = (m: BotMind) => (random(m) < 0.15 ? 1 : 0.45 + random(m) * 0.45);

function choose(g: GameState, h: Hider, m: BotMind, reach: number) {
  const free = COVERS.map((c, i) => ({ c, i })).filter(({ c, i }) =>
    i !== m.cover && Math.hypot(c.x - h.x, c.y - h.y) < reach
    && !g.hiders.some((o) => o !== h && o.status === "alive" && Math.hypot(o.x - c.x, o.y - c.y) < 60));
  const pick = free[Math.floor(random(m) * free.length)];
  if (!pick) return;
  m.cover = pick.i;
  m.path = [...findPath(h, pick.c, WALLS), { x: pick.c.x, y: pick.c.y }];
}

export function botInput(g: GameState, h: Hider, m: BotMind): Input {
  const stay = (action: boolean): Input => ({ x: 0, y: 0, action });
  if (h.status !== "alive") return stay(false);
  if (m.cover < 0) {
    m.limit = nextLimit(m);
    // 숨어 있던 사람을 이어받았으면 그 자리에 그대로 있는다.
    m.cover = COVERS.findIndex((c) => isInsideCover(h.x, h.y, c));
    if (m.cover < 0) choose(g, h, m, 900);
  }

  const speed = (g.config.hiderSpeed - g.config.hiderSpeedLossPerSize * h.z) * (h.floating ? g.config.floatSpeedFactor : 1);
  while (m.path[0] && Math.hypot(m.path[0].x - h.x, m.path[0].y - h.y) < (m.path.length > 1 ? 12 : 4)) m.path.shift();
  const to = m.path[0];
  if (to) {
    const dx = to.x - h.x, dy = to.y - h.y, d = Math.hypot(dx, dy), k = Math.max(0.2, Math.min(1, d / (speed * DT)));
    return { x: (dx / d) * k, y: (dy / d) * k, action: false };
  }

  if (!m.venting && (h.z >= m.limit || h.floating)) m.venting = true;
  if (m.venting && h.z <= 0.04) {
    m.venting = false;
    m.limit = nextLimit(m);
    if (random(m) < 0.6) choose(g, h, m, 520);
  }
  return stay(m.venting);
}

/** 컴퓨터 술래. 연결이 끊긴 술래를 대신한다. */
export interface SeekerMind {
  rng: number; path: Point[];
  /** 소리가 났거나 사람을 마지막으로 본 곳. 도착하면 한 번 찔러 본다. */
  suspect: Point | null;
  wait: number; repath: number; pressed: boolean;
}
export const newSeekerMind = (seed: number): SeekerMind =>
  ({ rng: seed >>> 0, path: [], suspect: null, wait: 0, repath: 0, pressed: false });

/** 사람 술래의 화면에 오는 정보(GameView)만 받는다. 게임 상태를 받지 않으므로 숨은 위치를 알 수 없다. */
export function seekerInput(v: GameView, m: SeekerMind, c: GameConfig): Input {
  const me = v.self, stay: Input = { x: 0, y: 0, action: false };
  const canPress = !m.pressed && !v.pokeIn && v.needles > 0;
  m.pressed = false;
  if (v.phase !== "seeking") return stay;

  const toward = (p: Point, slow = 1): Input => {
    const dx = p.x - me.x, dy = p.y - me.y, d = Math.hypot(dx, dy) || 1, k = Math.max(0.2, Math.min(slow, d / (c.seekerSpeed * DT)));
    return { x: (dx / d) * k, y: (dy / d) * k, action: false };
  };
  const aimed = (p: Point) => Math.abs(angleDiff(Math.atan2(p.y - me.y, p.x - me.x), me.angle)) < 0.12;
  const press = (): Input => { m.pressed = true; return { ...stay, action: true }; };
  const far = (p: Point) => Math.hypot(p.x - me.x, p.y - me.y);

  const noise = v.noises.at(-1);
  if (noise) { m.suspect = { x: noise.x, y: noise.y }; m.path = findPath(me, noise, WALLS_AND_COVERS); m.wait = 0; }

  const target = v.visiblePlayers.filter((p) => !p.flying).sort((a, b) => far(a) - far(b))[0];
  if (target) {
    m.suspect = { x: target.x, y: target.y };
    m.wait = 0;
    if (far(target) < c.pokeReach + bodyRadius(target.size ?? 0, c) - 4 && aimed(target) && canPress) return press();
    if (--m.repath <= 0) { m.repath = 5; m.path = findPath(me, target, WALLS_AND_COVERS).slice(1); }
    if (far(target) < 110 && isLineClear(me, target)) return toward(target);
  }

  while (m.path[0] && far(m.path[0]) < 10) m.path.shift();
  if (m.path[0]) return toward(m.path[0]);

  if (m.suspect) {
    const near = far(m.suspect) < c.pokeReach + c.radiusBase;
    if (near && !aimed(m.suspect) && m.wait++ < 20) return toward(m.suspect, 0.2);
    const poke = near && canPress && COVERS.some((q) => isInsideCover(m.suspect!.x, m.suspect!.y, q));
    m.suspect = null;
    m.wait = 8;
    if (poke) return press();
  }
  if (m.wait-- > 0) return stay;
  // 순찰: 아무 숨을 곳이나 골라 간다. 가끔은 근거 없이 찔러 본다.
  const next = COVERS[Math.floor(random(m) * COVERS.length)]!;
  m.path = findPath(me, next, WALLS_AND_COVERS);
  if (random(m) < 0.15) m.suspect = { x: next.x, y: next.y };
  m.wait = 4 + Math.floor(random(m) * 10);
  return stay;
}
