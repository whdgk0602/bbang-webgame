import { edgeMarker, lookAt } from "./camera.ts";
import { POP_MS, PUFF_MS, type Effects } from "./effects.ts";
import { tootText } from "./text.ts";
import {
  CONFIG, COVERS, SIZE, SOLIDS, bodyRadius, castRay, isInsideCover,
  type Cover, type PlayerView, type Solid,
} from "../../../packages/game/src/index.ts";

export interface Ring { x: number; y: number; radius: number; born: number; size: number }
export interface Scene {
  effects: Effects;
  /** 카메라가 따라갈 사람 */
  focus: PlayerView | null;
  who: (id: string) => { nickname: string; color: string };
  self: PlayerView | null;
  others: PlayerView[];
  rings: Ring[];
  /** 점수판과 조작 안내가 맵을 가리는 높이(px) */
  inset: { top: number; bottom: number };
  /** 마지막으로 찌른 시각(ms) */
  pokedAt: number;
}

const RING = "#ff4f6d", INK = "#35102a", CREAM = "#fff3dc";
const RING_SPEED = 480;

export function createRenderer(canvas: HTMLCanvasElement) {
  const main = canvas.getContext("2d")!;
  let g = main; // 그리기 함수들이 쓰는 대상. 배경을 만들 때만 잠시 바꾼다.
  const still = document.createElement("canvas");
  const shade = document.createElement("canvas"), dark = shade.getContext("2d")!;
  const box = (x: number, y: number, w: number, h: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  const dot = (x: number, y: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, 7); g.fill(); };
  const oval = (x: number, y: number, a: number, b: number, rot: number, c: string) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, rot, 0, 7); g.fill(); };
  const label = (text: string, x: number, y: number, size: number, c: string) => { g.fillStyle = c; g.font = `${size}px Jua,sans-serif`; g.textAlign = "center"; g.fillText(text, x, y); };

  function floor() {
    for (let y = 0; y < SIZE / 40; y++) {
      g.fillStyle = y % 2 ? "#eea05c" : "#f3a866"; g.fillRect(0, y * 40, SIZE, 41);
      g.fillStyle = "#d98847"; g.fillRect((y * 190) % SIZE, y * 40, 3, 40); g.fillRect((y * 190 + 430) % SIZE, y * 40, 3, 40); g.fillRect((y * 190 + 810) % SIZE, y * 40, 3, 40);
    }
    box(470, 100, 270, 230, 24, "#1f9e9a"); box(484, 114, 242, 202, 16, "#35b5ad");
    box(190, 390, 250, 320, 24, "#f7d9b0"); box(204, 404, 222, 292, 16, "#ffe8c8");
    box(920, 90, 260, 260, 24, "#8a5cc2"); box(934, 104, 232, 232, 16, "#a67bdb");
    box(530, 690, 220, 380, 24, "#d9603f"); box(544, 704, 192, 352, 16, "#ea7a58");
    box(880, 800, 250, 210, 24, "#3f8f6b"); box(894, 814, 222, 182, 16, "#58ab85");
  }

  function solid({ x, y, w, h, kind }: Solid) {
    box(x + 5, y + 8, w, h, 8, "#0003");
    if (kind === "wall") { box(x, y, w, h, 5, "#54183a"); box(x + 5, y + 5, w - 10, h - 10, 3, "#7d2b57"); }
    if (kind === "sofa") { box(x, y, w, h, 18, "#c93658"); box(x + 16, y + 22, 62, 50, 10, "#f0637f"); box(x + 82, y + 22, 62, 50, 10, "#f0637f"); }
    if (kind === "shelf") { box(x, y, w, h, 4, "#7a4526"); for (let i = 0; i < 12; i++) box(x + 8 + i * 15.5, y + 8, 12, 26, 2, ["#ffd23f", "#38b6ff", "#ff4f6d", CREAM][i % 4]!); }
    if (kind === "counter") { box(x, y, w, h, 4, CREAM); box(x + 20, y + 8, 46, 24, 6, "#a9bcc4"); dot(x + 100, y + 20, 12, INK); dot(x + 132, y + 20, 12, INK); }
    if (kind === "fridge") { box(x, y, w, h, 8, "#dfeef2"); box(x + 8, y + 62, 64, 8, 4, "#9db6bf"); }
    if (kind === "tub") { box(x, y, w, h, 34, "#fff"); box(x + 12, y + 12, w - 24, h - 24, 26, "#8edcf5"); dot(x + 44, y + 50, 15, "#ffffffcc"); dot(x + 66, y + 62, 20, "#ffffffcc"); }
    if (kind === "tv") { box(x, y + 8, w, h - 8, 4, "#7a4526"); box(x + 30, y + 4, w - 60, 14, 4, INK); }
  }

  function cover(c: Cover) {
    const x = c.x - c.w / 2, y = c.y - c.h / 2, r = c.w / 2;
    if (c.kind === "table") { dot(c.x, c.y, r, "#8c4a24"); dot(c.x, c.y - 3, r - 4, "#b8672f"); dot(c.x - 8, c.y - 10, 13, CREAM); dot(c.x - 8, c.y - 10, 8, "#ff4f6d"); }
    if (c.kind === "bed") { box(x, y, c.w, c.h, 12, CREAM); box(x + 34, y, c.w - 34, c.h, 12, "#5877e0"); for (let i = 0; i < 3; i++) box(x + 44 + i * 28, y, 12, c.h, 0, "#7b96f0"); }
    if (c.kind === "curtain") { box(x, y, c.w, c.h, 8, "#e0457b"); for (let i = 0; i < 4; i++) c.h > c.w ? box(x, y + 8 + i * 27, c.w, 12, 5, "#f77aa2") : box(x + 8 + i * 27, y, 12, c.h, 5, "#f77aa2"); }
    if (c.kind === "tent") {
      box(x, y, c.w, c.h, 8, "#2f8f5b");
      for (const [edge, color] of [[y, "#54bd80"], [y + c.h, "#23734a"]] as const) { g.fillStyle = color; g.beginPath(); g.moveTo(x, edge); g.lineTo(c.x, c.y); g.lineTo(x + c.w, edge); g.fill(); }
    }
    if (c.kind === "box") { box(x, y, c.w, c.h, 4, "#c78a4e"); box(x + 4, y + 4, c.w - 8, c.h / 2 - 6, 2, "#dea468"); box(x + 4, y + c.h / 2 + 2, c.w - 8, c.h / 2 - 6, 2, "#dea468"); box(c.x - 7, y, 14, c.h, 0, "#f3dfb4"); }
    if (c.kind === "laundry") { dot(c.x, c.y, r, "#eadcf7"); dot(c.x - 14, c.y - 12, 24, "#b388ff"); dot(c.x + 16, c.y - 8, 20, "#ffd23f"); dot(c.x + 2, c.y + 18, 23, "#7fe0b8"); }
    if (c.kind === "plant") { dot(c.x, c.y, r, "#23734a"); for (let i = 0; i < 9; i++) { const a = i * 0.7; oval(c.x + Math.cos(a) * 24, c.y + Math.sin(a) * 24, 21, 10, a, i % 2 ? "#3fae6b" : "#5ccb84"); } }
  }

  function balloon(p: PlayerView, mine: boolean, t: number, color: string, name: string) {
    const z = p.size ?? 0, r = bodyRadius(z), lift = p.floating ? 20 + Math.sin(t / 300) * 6 : 0;
    const x = p.x + (z > 0.82 && !p.flying ? Math.sin(t / 28) * 2.2 : 0), y = p.y - lift;
    oval(p.x + 4, p.y + r * 0.75 + (p.floating ? 18 : 0), r * 0.8, r * 0.35, 0, "#0003");
    g.save(); g.translate(x, y); if (p.flying) {
      // 바람이 빠지며 늘어났다 줄었다 한다.
      const s = 0.22 * Math.sin(t / 38);
      g.rotate(p.angle);
      g.scale(1 + s, 1 - s);
    }
    g.fillStyle = color; g.beginPath(); g.moveTo(-7, r + 7); g.lineTo(0, r - 4); g.lineTo(7, r + 7); g.fill();
    dot(0, 0, r, color);
    g.save(); g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip(); dot(r * 0.3, r * 0.45, r * 1.02, "#0000001c"); dot(-r * 0.08, -r * 0.1, r * 0.86, color); g.restore();
    oval(-r * 0.42, -r * 0.5, r * 0.2, r * 0.11, -0.7, "#ffffffb0");
    const eye = 5 + z * 3, pupil = z > 0.8 || p.flying ? 1.8 : eye * 0.55;
    for (const s of [-1, 1]) {
      dot(s * r * 0.32, -r * 0.08, eye, "#fff"); dot(s * r * 0.32, -r * 0.08, pupil, INK);
      if (z > 0.4) dot(s * r * 0.58, r * 0.24, r * 0.2, "#ff9bb3aa");
    }
    g.strokeStyle = INK; g.lineWidth = 2.5; g.lineCap = "round"; g.beginPath();
    if (p.flying) g.arc(0, r * 0.36, r * 0.2, 0, 7);
    else if (z > 0.6) { g.moveTo(-4, r * 0.34); g.lineTo(4, r * 0.34); }
    else g.arc(0, r * 0.18, r * 0.2, 0.3, 2.8);
    g.stroke(); g.restore();
    if (mine && !p.flying) {
      g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 3, 0, 7); g.stroke();
    }
    if (name && !p.flying) label(name, x, y - r - 12, mine ? 22 : 18, INK);
  }

  function ghost(p: PlayerView, mine: boolean, t: number, color: string, name: string) {
    const x = p.x, y = p.y + Math.sin(t / 260 + p.id.length) * 4, r = 19;
    g.globalAlpha = mine ? 0.85 : 0.6;
    g.fillStyle = color; g.beginPath(); g.arc(x, y - 4, r, Math.PI, 0);
    for (let i = 0; i <= 12; i++) g.lineTo(x + r - (i / 12) * 2 * r, y + 16 + Math.sin(i * 1.57 + t / 120) * 4);
    g.closePath(); g.fill();
    g.fillStyle = "#ffffff66"; g.fill();
    for (const s of [-1, 1]) dot(x + s * 7, y - 5, 3.5, INK);
    oval(x, y + 5, 4, 5, 0, INK);
    label(name, x, y - 30, mine ? 22 : 16, INK);
    g.globalAlpha = 1;
  }

  /** 테두리를 두른 만화 글자 */
  function shout(text: string, x: number, y: number, size: number, tilt: number, c: string) {
    g.save(); g.translate(x, y); g.rotate(tilt);
    g.font = `${size}px Jua,sans-serif`; g.textAlign = "center"; g.lineJoin = "round";
    g.strokeStyle = "#fff"; g.lineWidth = size / 4; g.strokeText(text, 0, 0);
    g.fillStyle = c; g.fillText(text, 0, 0);
    g.restore();
  }

  function hunter(p: PlayerView, name: string, sincePoke: number) {
    const stab = sincePoke < 220 ? Math.sin((sincePoke / 220) * Math.PI) : 0;
    const tip = 40 + stab * (CONFIG.pokeReach - 40);
    g.save(); g.translate(p.x, p.y); g.rotate(p.angle); dot(3, 5, 19, "#0003");
    g.lineCap = "round";
    g.strokeStyle = "#fff"; g.lineWidth = 5; g.beginPath(); g.moveTo(8, 10); g.lineTo(tip - 14, 2); g.stroke();
    g.strokeStyle = "#5d717a"; g.lineWidth = 3; g.beginPath(); g.moveTo(tip - 14, 2); g.lineTo(tip, 0); g.stroke();
    dot(7, 14, 7, "#ffd9b3"); dot(7, -14, 7, "#ffd9b3"); dot(0, 0, 18, "#2b2140"); dot(2, 0, 14, "#ffd9b3");
    g.fillStyle = "#2b2140"; g.beginPath(); g.arc(0, 0, 15, 1.2, 5.1); g.fill();
    dot(9, -5, 3, INK); dot(9, 5, 3, INK); g.restore();
    label(name, p.x, p.y - 28, 20, INK);
  }

  /** 바닥과 큰 가구는 변하지 않으므로 한 번 그려 두고 다시 쓴다. */
  function background(k: number) {
    const size = Math.round(SIZE * k);
    if (still.width === size) return still;
    still.width = still.height = size;
    g = still.getContext("2d")!;
    g.scale(size / SIZE, size / SIZE);
    floor();
    SOLIDS.forEach(solid);
    g = main;
    return still;
  }

  /** 시야 모양. 규칙과 같은 거리와 각도를 쓴다. */
  function sightPath(ctx: CanvasRenderingContext2D, s: PlayerView) {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    for (let i = -24; i <= 24; i++) {
      const a = s.angle + (i / 24) * CONFIG.viewHalfAngle, d = castRay(s, a, CONFIG.viewDistance);
      ctx.lineTo(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d);
    }
    ctx.closePath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2, d = castRay(s, a, CONFIG.nearSense);
      ctx[i ? "lineTo" : "moveTo"](s.x + Math.cos(a) * d, s.y + Math.sin(a) * d);
    }
    ctx.closePath();
  }

  return function draw(scene: Scene, now: number) {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    for (const c of [canvas, shade]) if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const [sx, sy] = scene.effects.shake(now), still = lookAt(scene.focus, w, h, scene.inset);
    const cam = { ...still, x: still.x + sx / still.scale, y: still.y + sy / still.scale };
    const toWorld = (ctx: CanvasRenderingContext2D) => { const k = cam.scale * dpr; ctx.setTransform(k, 0, 0, k, -cam.x * k, -cam.y * k); };
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    toWorld(g);
    g.drawImage(background(cam.scale * dpr), 0, 0, SIZE, SIZE);
    const { self } = scene, all = self ? [...scene.others, self] : scene.others;
    const seeker = all.find((p) => p.role === "seeker"), hiders = all.filter((p) => p.role === "hider");
    const aloft = (p: PlayerView) => p.floating || p.flying;

    // 술래에게는 가구 밑 사람의 이름표를 붙이지 않는다. 이름표가 가려진 몸의 위치를 알려주기 때문이다.
    const tag = (h: PlayerView) => (h === self ? "나" : self?.role === "seeker" && !aloft(h) ? "" : scene.who(h.id).nickname);
    const paint = (h: PlayerView) => balloon(h, h === self, now, scene.who(h.id).color, tag(h));
    for (const h of hiders) if (!aloft(h)) paint(h);
    for (const c of COVERS) {
      // 유령은 친구가 어디 숨었는지 봐야 거리를 둘 수 있다.
      g.globalAlpha = self?.role === "ghost" || (self?.role === "hider" && !aloft(self) && isInsideCover(self.x, self.y, c, 10)) ? 0.5 : 1;
      cover(c);
      g.globalAlpha = 1;
    }
    if (seeker) {
      if (self === seeker) {
        // 술래 화면에서는 시야 밖을 어둡게 한다.
        toWorld(dark);
        dark.globalCompositeOperation = "copy"; dark.fillStyle = "#35102a88"; dark.fillRect(0, 0, SIZE, SIZE);
        dark.globalCompositeOperation = "destination-out"; dark.fillStyle = "#000"; sightPath(dark, seeker); dark.fill();
        g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(shade, 0, 0); toWorld(g);
      } else { sightPath(g, seeker); g.fillStyle = "#fff7a866"; g.fill(); }
      hunter(seeker, self === seeker ? "나" : scene.who(seeker.id).nickname, now - scene.pokedAt);
    }
    for (const p of all) if (p.role === "ghost") ghost(p, p === self, now, scene.who(p.id).color, p === self ? "나" : scene.who(p.id).nickname);
    for (const p of scene.effects.puffs) {
      const k = (now - p.born) / PUFF_MS;
      g.globalAlpha = 0.75 * (1 - k);
      dot(p.x, p.y, p.size * (0.6 + k), "#fff");
    }
    g.globalAlpha = 1;
    for (const h of hiders) if (aloft(h)) paint(h);
    for (const p of scene.effects.pops) {
      const k = (now - p.born) / POP_MS;
      g.globalAlpha = 1 - k * k;
      g.fillStyle = "#ffd23f"; g.beginPath();
      for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2, r = (i % 2 ? 34 : 70) * (0.5 + k); g.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); }
      g.closePath(); g.fill();
      shout("빵!", p.x, p.y + 14, 44 + k * 14, -0.12, RING);
    }
    g.globalAlpha = 1;
    for (const r of scene.rings) {
      const size = 10 + ((now - r.born) / 1000) * RING_SPEED;
      // 작은 소리도 눈에 띄도록 물결은 최소 0.5초 남긴다.
      const life = Math.max(0.5, r.radius / RING_SPEED), k = (now - r.born) / 1000 / life;
      if (k >= 1) continue;
      g.globalAlpha = 1 - k; g.strokeStyle = RING; g.lineWidth = 6;
      g.beginPath(); g.arc(r.x, r.y, Math.min(size, r.radius), 0, 7); g.stroke();
      dot(r.x, r.y, 7, RING);
      g.globalAlpha = 1;
    }
    for (const r of scene.rings) {
      const k = (now - r.born) / 1000;
      if (k >= 1) continue;
      g.globalAlpha = 1 - k ** 3;
      shout(tootText(r.size), r.x + Math.sin(r.born) * 16, r.y - 26 - k * 46, 17 + r.size * 22, Math.sin(r.born * 2) * 0.2, RING);
    }
    g.globalAlpha = 1;

    // 화면 밖의 사람과 소리는 가장자리에 방향으로 알린다. 서버가 보내 준 것만 표시한다.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const top = scene.inset.top, vh = h - top - scene.inset.bottom, inner = { ...cam, y: cam.y + top / cam.scale };
    const mark = (p: { x: number; y: number }, color: string, text: string) => {
      if (!scene.focus) return;
      const m = edgeMarker(inner, w, vh, p, 26);
      if (!m) return;
      g.save(); g.translate(m.x, m.y + top); g.rotate(m.angle);
      g.fillStyle = color; g.beginPath(); g.moveTo(24, 0); g.lineTo(8, -13); g.lineTo(8, 13); g.fill();
      g.restore();
      dot(m.x, m.y + top, 15, color); label(text, m.x, m.y + top + 6, 17, "#fff");
    };
    // 숨는 사람에게는 술래만, 술래에게는 떠오른 사람만 가리킨다. 동료까지 가리키면 어지럽다.
    for (const p of scene.others) {
      if (p.role === "seeker") mark(p, INK, "술");
      else if (self?.role === "seeker") mark(p, "#c93658", "빵");
    }
    for (const r of scene.rings) if (now - r.born < 900) mark(r, "#c93658", "♪");
  };
}
