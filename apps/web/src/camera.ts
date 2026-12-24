import { SIZE } from "../../../packages/game/src/index.ts";

/** x, y는 화면 왼쪽 위의 맵 좌표, scale은 맵 1칸당 픽셀이다. */
export interface Camera { x: number; y: number; scale: number }
interface Point { x: number; y: number }

/** 화면의 짧은 쪽에 보이는 맵 길이. 술래의 시야(양쪽 330)가 다 들어와야 한다. */
const VISIBLE = 700;

/** 내 캐릭터를 따라간다. inset은 점수판처럼 맵을 가리는 부분의 높이(px)다. */
export function lookAt(self: Point | null, w: number, h: number, inset: { top: number; bottom: number }): Camera {
  if (!self) {
    const scale = Math.min(w, h) / SIZE;
    return { scale, x: (SIZE - w / scale) / 2, y: (SIZE - h / scale) / 2 };
  }
  const open = h - inset.bottom, scale = Math.min(w, open) / VISIBLE;
  const follow = (center: number, view: number, before: number) => {
    const lo = 0 - before, hi = SIZE - view;
    return lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, center - view / 2));
  };
  return {
    scale,
    x: follow(self.x, w / scale, 0),
    y: follow(self.y, open / scale, inset.top / scale),
  };
}

/** 화면 밖에 있으면 그 방향의 가장자리 위치(px)와 각도를, 안에 있으면 null을 준다. */
export function edgeMarker(c: Camera, w: number, h: number, p: Point, margin: number) {
  const x = (p.x - c.x) * c.scale, y = (p.y - c.y) * c.scale;
  if (x >= 0 && x <= w && y >= 0 && y <= h) return null;
  const dx = x - w / 2, dy = y - h / 2;
  const k = Math.min((w / 2 - margin) / Math.abs(dx || 1e-9), (h / 2 - margin) / Math.abs(dy || 1e-9));
  return { x: w / 2 + dx * k, y: h / 2 + dy * k, angle: Math.atan2(dy, dx) };
}
