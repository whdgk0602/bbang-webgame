import { COVERS, SIZE, SOLIDS, type Cover, type Rect } from "./map.ts";

export interface Point { x: number; y: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function isInsideCover(x: number, y: number, c: Cover, margin = 0): boolean {
  return c.round
    ? Math.hypot(x - c.x, y - c.y) < c.w / 2 + margin
    : Math.abs(x - c.x) < c.w / 2 + margin && Math.abs(y - c.y) < c.h / 2 + margin;
}

/** 선분 a→b가 사각형 안쪽을 지나기 시작하는 비율(0~1). 지나지 않으면 null. 1px 안쪽으로 줄여 맞닿은 경우는 뺀다. */
function rectEntry(a: Point, b: Point, r: Rect): number | null {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, r.x + 1, r.x + r.w - 1],
    [a.y, b.y - a.y, r.y + 1, r.y + r.h - 1],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p <= lo || p >= hi) return null;
      continue;
    }
    const u = (lo - p) / d, v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 >= t1) return null;
  }
  return t0;
}

export function isLineClear(a: Point, b: Point): boolean {
  return SOLIDS.every((r) => rectEntry(a, b, r) === null);
}

/** 시야를 그릴 때 쓴다. 벽이나 맵 끝에 막힐 때까지의 거리. */
export function castRay(from: Point, angle: number, max: number): number {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let d = max;
  if (dx > 0) d = Math.min(d, (SIZE - from.x) / dx); else if (dx < 0) d = Math.min(d, -from.x / dx);
  if (dy > 0) d = Math.min(d, (SIZE - from.y) / dy); else if (dy < 0) d = Math.min(d, -from.y / dy);
  const to = { x: from.x + dx * d, y: from.y + dy * d };
  let t = 1;
  for (const r of SOLIDS) t = Math.min(t, rectEntry(from, to, r) ?? 1);
  return d * t;
}

function pushFromRect(p: Point, r: number, q: Rect) {
  const dx = p.x - clamp(p.x, q.x, q.x + q.w), dy = p.y - clamp(p.y, q.y, q.y + q.h), d = Math.hypot(dx, dy);
  if (d >= r) return;
  if (d > 0.01) {
    p.x += (dx / d) * (r - d);
    p.y += (dy / d) * (r - d);
    return;
  }
  // 중심이 안에 들어갔으면 가장 가까운 변으로 내보낸다.
  const [depth, sx, sy] = ([
    [p.x - q.x, -1, 0], [q.x + q.w - p.x, 1, 0], [p.y - q.y, 0, -1], [q.y + q.h - p.y, 0, 1],
  ] as [number, number, number][]).reduce((a, b) => (b[0] < a[0] ? b : a));
  p.x += sx * (depth + r);
  p.y += sy * (depth + r);
}

function pushFromCover(p: Point, r: number, c: Cover) {
  if (!c.round) return pushFromRect(p, r, { x: c.x - c.w / 2, y: c.y - c.h / 2, w: c.w, h: c.h });
  const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy), min = c.w / 2 + r;
  if (d >= min) return;
  p.x = c.x + (d ? dx / d : 1) * min;
  p.y = c.y + (d ? dy / d : 0) * min;
}

/** 큰 가구와 맵 끝에서 밀어낸다. 술래는 숨을 곳에도 막힌다. */
export function resolveCollision(p: Point, r: number, blockedByCovers: boolean) {
  for (let i = 0; i < 4; i++) {
    for (const q of SOLIDS) pushFromRect(p, r, q);
    if (blockedByCovers) for (const c of COVERS) pushFromCover(p, r, c);
    // 풍선은 말랑해서 맵 끝에 조금 눌린다.
    const edge = blockedByCovers ? r : r * 0.8;
    p.x = clamp(p.x, edge, SIZE - edge);
    p.y = clamp(p.y, edge, SIZE - edge);
  }
}
