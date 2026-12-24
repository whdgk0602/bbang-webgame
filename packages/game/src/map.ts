export interface Rect { x: number; y: number; w: number; h: number }
export interface Solid extends Rect { kind: "shelf" | "counter" | "fridge" | "wall" | "sofa" | "tub" | "tv" }
/** 숨을 곳. x, y는 중심이다. round면 지름이 w인 원이다. */
export interface Cover extends Rect {
  kind: "table" | "bed" | "curtain" | "tent" | "box" | "laundry" | "plant";
  round?: boolean;
}

export const SIZE = 1200;

export const SOLIDS: readonly Solid[] = [
  { x: 240, y: 0, w: 200, h: 40, kind: "shelf" },
  { x: 560, y: 0, w: 160, h: 40, kind: "counter" },
  { x: 720, y: 0, w: 80, h: 80, kind: "fridge" },
  { x: 900, y: 0, w: 200, h: 40, kind: "shelf" },
  { x: 400, y: 160, w: 40, h: 200, kind: "wall" },
  { x: 840, y: 120, w: 40, h: 240, kind: "wall" },
  { x: 520, y: 440, w: 200, h: 40, kind: "wall" },
  { x: 920, y: 520, w: 280, h: 40, kind: "wall" },
  { x: 120, y: 520, w: 40, h: 160, kind: "wall" },
  { x: 780, y: 640, w: 40, h: 220, kind: "wall" },
  { x: 240, y: 840, w: 240, h: 40, kind: "wall" },
  { x: 120, y: 240, w: 160, h: 80, kind: "sofa" },
  { x: 560, y: 960, w: 160, h: 80, kind: "sofa" },
  { x: 1080, y: 1080, w: 120, h: 120, kind: "tub" },
  { x: 340, y: 1160, w: 160, h: 40, kind: "tv" },
];

export const COVERS: readonly Cover[] = [
  // 왼쪽 위
  { kind: "laundry", x: 78, y: 88, w: 94, h: 94, round: true },
  { kind: "curtain", x: 33, y: 420, w: 66, h: 112 },
  { kind: "plant", x: 330, y: 430, w: 90, h: 90, round: true },
  // 오른쪽 위
  { kind: "table", x: 640, y: 200, w: 92, h: 92, round: true },
  { kind: "bed", x: 1030, y: 200, w: 128, h: 92 },
  { kind: "curtain", x: 1167, y: 380, w: 66, h: 112 },
  // 왼쪽 아래
  { kind: "bed", x: 282, y: 602, w: 128, h: 92 },
  { kind: "box", x: 480, y: 602, w: 88, h: 88 },
  { kind: "box", x: 120, y: 960, w: 88, h: 88 },
  { kind: "laundry", x: 330, y: 1010, w: 94, h: 94, round: true },
  // 오른쪽 아래
  { kind: "table", x: 640, y: 780, w: 92, h: 92, round: true },
  { kind: "plant", x: 1000, y: 660, w: 90, h: 90, round: true },
  { kind: "tent", x: 1000, y: 900, w: 104, h: 92 },
  { kind: "curtain", x: 820, y: 1167, w: 112, h: 66 },
];

export const SEEKER_SPAWN = { x: 720, y: 560 };
export const HIDER_SPAWN = { x: 480, y: 480 };
