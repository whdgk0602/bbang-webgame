import { CONFIG, DT, TICK_RATE, type GameConfig } from "./config.ts";
import { isLineClear, resolveCollision } from "./geometry.ts";
import { HIDER_SPAWN, SEEKER_SPAWN, SIZE } from "./map.ts";
import { angleDiff, bodyRadius as radius, canSee } from "./vision.ts";

export interface Input { x: number; y: number; action: boolean }
export type RoundPhase = "lobby" | "hiding" | "seeking" | "round_result";

export interface Hider {
  id: string; x: number; y: number; angle: number;
  z: number; floating: boolean;
  status: "alive" | "flying" | "ghost";
  flyLeft: number; flyX: number; flyY: number;
  noiseIn: number; deflating: boolean; vents: number;
  aliveTicks: number; holdTicks: number;
  /** 바람을 빼지 않고 버틴 틱과 그 최고 기록, 가장 크게 뀐 크기 */
  streak: number; bestStreak: number; loudest: number;
  /** 잡힐 때 누르고 있던 버튼이 유령의 행동이 되지 않게 기억한다. */
  actionHeld: boolean;
  /** 유령이 다시 가짜 소리를 낼 수 있을 때까지 남은 초 */
  hauntIn: number;
  fake: FakeVent | null;
}
/** 바람이 빠지는 몸. 진짜와 유령의 가짜가 같은 계산을 쓴다. */
interface Venting { x: number; y: number; z: number; noiseIn: number; deflating: boolean }
interface FakeVent extends Venting { until: number }
export interface Seeker {
  id: string; x: number; y: number; angle: number;
  needles: number; pokeIn: number; stun: number; actionHeld: boolean;
}
export interface Noise { playerId: string; x: number; y: number; radius: number }
export type GameEvent = { type: "poke"; hit: boolean } | { type: "caught"; id: string };
export interface RoundResult { winner: "hider" | "seeker"; seconds: number; misses: number; vents: number }

export interface GameState {
  config: GameConfig;
  rng: number;
  tick: number;
  phase: RoundPhase;
  endsAtTick: number;
  hiders: Hider[];
  seeker: Seeker;
  /** 이번 틱에 생긴 것만 담는다. */
  noises: Noise[];
  events: GameEvent[];
  result: RoundResult | null;
}

const IDLE: Input = { x: 0, y: 0, action: false };
const EPS = 1e-9;

export const bodyRadius = (z: number, cfg: GameConfig = CONFIG) => radius(z, cfg);

export function createGame(o: { seed: number; seekerId: string; hiderIds: string[]; config?: GameConfig }): GameState {
  const config = o.config ?? CONFIG;
  return {
    config, rng: o.seed >>> 0, tick: 0, phase: "hiding",
    endsAtTick: Math.round(config.hideSeconds * TICK_RATE),
    hiders: o.hiderIds.map(newHider),
    seeker: { id: o.seekerId, ...SEEKER_SPAWN, angle: Math.PI / 2, needles: config.needles, pokeIn: 0, stun: 0, actionHeld: false },
    noises: [], events: [], result: null,
  };
}

function newHider(id: string, i: number): Hider {
  return {
    id, x: HIDER_SPAWN.x - i * 30, y: HIDER_SPAWN.y, angle: 0, z: 0, floating: false, status: "alive",
    flyLeft: 0, flyX: 0, flyY: 0, noiseIn: 0, deflating: false, vents: 0, aliveTicks: 0, holdTicks: 0,
    streak: 0, bestStreak: 0, loudest: 0, actionHeld: false, hauntIn: 0, fake: null,
  };
}

/** 대기실에서 술래 없이 돌아다니는 놀이터. 끝나지 않는다. */
export function createPractice(seed: number, config: GameConfig = CONFIG): GameState {
  return { ...createGame({ seed, seekerId: "", hiderIds: [], config }), phase: "lobby" };
}
export function addHider(g: GameState, id: string) {
  g.hiders.push(newHider(id, g.hiders.length));
}
export function removeHider(g: GameState, id: string) {
  g.hiders = g.hiders.filter((h) => h.id !== id);
}

/** 이번 라운드에서 각자 얻은 점수 */
export function scoreRound(g: GameState): Record<string, number> {
  const c = g.config, caught = g.hiders.filter((h) => h.status !== "alive").length;
  const points: Record<string, number> = { [g.seeker.id]: caught * Math.round(c.catchPointsTotal / g.hiders.length) };
  for (const h of g.hiders)
    points[h.id] = Math.floor(h.aliveTicks / TICK_RATE) * c.pointsPerSecond
      + Math.floor(h.holdTicks / TICK_RATE) * c.holdPointsPerSecond
      + (g.phase === "round_result" && h.status === "alive" ? c.survivePoints : 0);
  return points;
}

/** mulberry32. 상태를 밖에 두어 같은 시드면 같은 결과가 나온다. */
export function random(g: { rng: number }): number {
  g.rng = (g.rng + 0x6d2b79f5) >>> 0;
  let t = g.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function limited(input: Input, deadZone: number) {
  const d = Math.hypot(input.x, input.y);
  if (d < deadZone) return { x: 0, y: 0, moving: false };
  const k = d > 1 ? 1 / d : 1;
  return { x: input.x * k, y: input.y * k, moving: true };
}

export function stepGame(g: GameState, inputs: Record<string, Input>) {
  g.noises = [];
  g.events = [];
  if (g.phase === "round_result") return;
  g.tick++;

  for (const [i, h] of g.hiders.entries()) {
    const input = inputs[h.id] ?? IDLE, pressed = input.action && !h.actionHeld;
    h.actionHeld = input.action;
    if (h.status === "alive") stepHider(g, h, i, input);
    else if (h.status === "flying") stepFlying(g, h);
    else stepGhost(g, h, input, pressed);
  }
  if (g.phase === "lobby") return;
  stepSeeker(g, inputs[g.seeker.id] ?? IDLE);
  advancePhase(g);
}

/** 한 틱 걷는다. 브라우저도 같은 함수로 내 움직임을 예측한다. 실제로 움직였으면 true */
export function walkHider(h: Pick<Hider, "x" | "y" | "angle" | "z" | "floating">, input: Input, c: GameConfig): boolean {
  const move = limited(input, c.moveDeadZone);
  const speed = (c.hiderSpeed - c.hiderSpeedLossPerSize * h.z) * (h.floating ? c.floatSpeedFactor : 1);
  const from = { x: h.x, y: h.y };
  h.x += move.x * speed * DT;
  h.y += move.y * speed * DT;
  if (move.moving) h.angle = Math.atan2(move.y, move.x);
  resolveCollision(h, bodyRadius(h.z, c), false);
  // 벽을 밀기만 하면서 천천히 부푸는 편법을 막으려고 실제 이동 거리로 본다.
  return move.moving && Math.hypot(h.x - from.x, h.y - from.y) > 0.5;
}

export function walkSeeker(s: Pick<Seeker, "x" | "y" | "angle">, input: Input, c: GameConfig) {
  const move = limited(input, c.moveDeadZone);
  if (!move.moving) return;
  const turn = angleDiff(Math.atan2(move.y, move.x), s.angle), max = c.seekerTurnRate * DT;
  s.angle = angleDiff(s.angle + Math.max(-max, Math.min(max, turn)), 0);
  s.x += move.x * c.seekerSpeed * DT;
  s.y += move.y * c.seekerSpeed * DT;
  resolveCollision(s, c.seekerRadius, true);
}

function stepHider(g: GameState, h: Hider, index: number, input: Input) {
  const c = g.config, moved = walkHider(h, input, c);

  if (g.phase !== "hiding") {
    h.noiseIn = Math.max(-DT, h.noiseIn - DT);
    if (input.action && h.z > 0) {
      if (!h.deflating) h.vents++;
      h.loudest = Math.max(h.loudest, h.z);
      h.streak = 0;
      vent(g, h.id, h);
    } else {
      h.z = Math.min(1, h.z + (moved ? c.inflateMoving : c.inflateIdle) * DT);
    }
    h.deflating = input.action;
    if (h.z >= 1) h.floating = true;
    else if (h.floating && h.z < c.landBelow - EPS) h.floating = false;
    h.aliveTicks++;
    if (!h.deflating && !h.floating) h.bestStreak = Math.max(h.bestStreak, ++h.streak);
    if (h.z >= c.holdSize - EPS && !h.floating) h.holdTicks++;
  }
  if (h.floating) {
    const t = g.tick * DT;
    h.x += Math.sin(t / 0.7 + index) * c.floatDrift * DT;
    h.y += Math.cos(t / 0.9 + index) * c.floatDrift * DT;
  }
  resolveCollision(h, bodyRadius(h.z, c), false);
}

/** 바람을 한 틱만큼 빼고, 간격이 되면 소리를 낸다. */
function vent(g: GameState, playerId: string, b: Venting) {
  const c = g.config;
  if (b.noiseIn <= EPS) {
    g.noises.push({ playerId, x: b.x, y: b.y, radius: c.noiseBase + c.noisePerSize * b.z ** c.noiseExponent });
    b.noiseIn = (b.deflating ? b.noiseIn : 0) + c.noiseInterval;
  }
  b.z = Math.max(0, b.z - c.deflate * DT);
}

/** 유령은 가구와 벽을 통과한다. 브라우저도 같은 함수로 예측한다. */
export function walkGhost(h: Pick<Hider, "x" | "y" | "angle">, input: Input, c: GameConfig) {
  const move = limited(input, c.moveDeadZone), edge = c.radiusBase;
  if (move.moving) h.angle = Math.atan2(move.y, move.x);
  h.x = Math.max(edge, Math.min(SIZE - edge, h.x + move.x * c.ghostSpeed * DT));
  h.y = Math.max(edge, Math.min(SIZE - edge, h.y + move.y * c.ghostSpeed * DT));
}

/** 가짜 소리가 날 자리. 벽 속에서 나면 가짜임이 드러나므로 사람이 있을 수 있는 곳으로 밀어낸다. */
function fakeSpot(h: Hider, z: number, c: GameConfig) {
  const p = { x: h.x, y: h.y };
  resolveCollision(p, bodyRadius(z, c), false);
  return p;
}
/** 너무 가까운 곳의 소리는 숨은 사람을 일러바치는 셈이라 막는다. */
export function isTooCloseToHaunt(g: GameState, h: Hider, p: { x: number; y: number } = fakeSpot(h, 0, g.config)): boolean {
  return g.hiders.some((o) => o.status === "alive" && Math.hypot(o.x - p.x, o.y - p.y) < g.config.ghostNoiseDistance);
}

function stepGhost(g: GameState, h: Hider, input: Input, pressed: boolean) {
  const c = g.config;
  walkGhost(h, input, c);
  h.hauntIn = Math.max(0, h.hauntIn - DT);
  if (g.phase !== "seeking") return;
  if (pressed && h.hauntIn <= EPS) {
    const z = c.ghostNoiseSizeMin + random(g) * (c.ghostNoiseSizeMax - c.ghostNoiseSizeMin), p = fakeSpot(h, z, c);
    if (!isTooCloseToHaunt(g, h, p)) {
      h.fake = { ...p, z, noiseIn: 0, deflating: false, until: random(g) * 0.2 };
      h.hauntIn = c.ghostNoiseCooldown;
    }
  }
  if (!h.fake) return;
  h.fake.noiseIn = Math.max(-DT, h.fake.noiseIn - DT);
  vent(g, h.id, h.fake);
  h.fake.deflating = true;
  if (h.fake.z <= h.fake.until) h.fake = null;
}

function stepFlying(g: GameState, h: Hider) {
  h.flyX += (random(g) * 2 - 1) * 36 * DT;
  h.flyY += (random(g) * 2 - 1) * 36 * DT;
  const d = Math.hypot(h.flyX, h.flyY) || 1, step = g.config.flySpeed * DT;
  h.x += (h.flyX / d) * step;
  h.y += (h.flyY / d) * step;
  if (h.x < 30 || h.x > SIZE - 30) h.flyX *= -1;
  if (h.y < 30 || h.y > SIZE - 30) h.flyY *= -1;
  h.x = Math.max(30, Math.min(SIZE - 30, h.x));
  h.y = Math.max(30, Math.min(SIZE - 30, h.y));
  h.angle += 17 * DT;
  h.z = Math.max(0, h.z - 0.45 * DT);
  h.flyLeft -= DT;
  if (h.flyLeft <= EPS) h.status = "ghost";
}

function catchHider(g: GameState, h: Hider) {
  h.status = "flying";
  h.floating = false;
  h.flyLeft = g.config.flySeconds;
  h.flyX = random(g) * 2 - 1;
  h.flyY = -1;
  g.events.push({ type: "caught", id: h.id });
}

function stepSeeker(g: GameState, input: Input) {
  const c = g.config, s = g.seeker;
  const pressed = input.action && !s.actionHeld;
  s.actionHeld = input.action;
  if (g.phase !== "seeking") return;

  s.pokeIn = Math.max(0, s.pokeIn - DT);
  const stunned = s.stun > EPS;
  s.stun = Math.max(0, s.stun - DT);
  if (!stunned) {
    walkSeeker(s, input, c);
    if (pressed && s.pokeIn <= EPS && s.needles > 0) poke(g);
  }

  for (const h of g.hiders)
    if (h.status === "alive"
      && Math.hypot(h.x - s.x, h.y - s.y) < bodyRadius(h.z, c) + c.seekerRadius + c.touchReach
      && canSee(s, h, c)) catchHider(g, h);
}

function poke(g: GameState) {
  const c = g.config, s = g.seeker, dx = Math.cos(s.angle), dy = Math.sin(s.angle);
  s.pokeIn = c.pokeCooldown;
  let target: Hider | null = null, best = Infinity;
  for (const h of g.hiders) {
    if (h.status !== "alive") continue;
    const along = Math.max(0, Math.min(c.pokeReach, (h.x - s.x) * dx + (h.y - s.y) * dy));
    const tip = { x: s.x + dx * along, y: s.y + dy * along };
    const gap = Math.hypot(h.x - tip.x, h.y - tip.y);
    if (gap > bodyRadius(h.z, c) + c.pokeHalfWidth || along >= best || !isLineClear(s, h)) continue;
    target = h;
    best = along;
  }
  g.events.push({ type: "poke", hit: target !== null });
  if (target) return catchHider(g, target);
  s.needles--;
  s.stun = c.missStun;
}

function advancePhase(g: GameState) {
  const c = g.config;
  if (g.phase === "hiding") {
    if (g.tick >= g.endsAtTick) {
      g.phase = "seeking";
      g.endsAtTick = g.tick + Math.round(c.seekSeconds * TICK_RATE);
    }
    return;
  }
  const alive = g.hiders.some((h) => h.status === "alive");
  const finish = (winner: RoundResult["winner"]) => (g.result = {
    winner,
    seconds: Math.floor(c.seekSeconds - (g.endsAtTick - g.tick) * DT + EPS),
    misses: c.needles - g.seeker.needles,
    vents: g.hiders.reduce((n, h) => n + h.vents, 0),
  });
  // 승패는 잡힌 순간 정하고, 날아가는 연출이 끝나면 라운드를 닫는다.
  if (!alive) {
    if (!g.result) finish("seeker");
    if (!g.hiders.some((h) => h.status === "flying")) g.phase = "round_result";
  } else if (g.tick >= g.endsAtTick) {
    finish("hider");
    g.phase = "round_result";
  }
}
