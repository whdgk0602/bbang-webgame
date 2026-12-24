const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1],
};

/** 키보드, 조이스틱, 행동 버튼을 하나의 입력으로 합친다. 바뀔 때마다 onChange를 부른다. */
export function createControls(el: { stick: HTMLElement; knob: HTMLElement; canvas: HTMLElement; act: HTMLElement }, isActive: () => boolean, onChange: (i: { x: number; y: number; action: boolean }) => void) {
  const keys = new Set<string>();
  let joy = { x: 0, y: 0 }, space = false, touch = false;

  const emit = () => {
    let { x, y } = joy;
    for (const k of keys) { x += KEYS[k]![0]; y += KEYS[k]![1]; }
    const d = Math.max(1, Math.hypot(x, y));
    onChange({ x: x / d, y: y / d, action: space || touch });
  };
  const setJoy = (x: number, y: number) => {
    joy = { x, y };
    el.knob.style.transform = `translate(${x * 38}px,${y * 38}px)`;
    emit();
  };

  addEventListener("keydown", (e) => {
    if (!isActive() || (!KEYS[e.code] && e.code !== "Space")) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === "Space") space = true; else keys.add(e.code);
    emit();
  });
  addEventListener("keyup", (e) => {
    if (e.code === "Space") { if (!space) return; space = false; e.preventDefault(); }
    else if (!keys.delete(e.code)) return;
    emit();
  });

  const release = () => { keys.clear(); space = touch = false; setJoy(0, 0); };
  addEventListener("blur", release);
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });

  el.act.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.act.setPointerCapture(e.pointerId);
    touch = true;
    emit();
  });
  for (const n of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    el.act.addEventListener(n, () => { if (touch) { touch = false; emit(); } });
  addEventListener("contextmenu", (e) => { if (isActive()) e.preventDefault(); });

  const pad = (target: HTMLElement, centered: boolean) => {
    let id: number | null = null, ox = 0, oy = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const x = (e.clientX - ox) / 44, y = (e.clientY - oy) / 44, d = Math.max(1, Math.hypot(x, y));
      setJoy(x / d, y / d);
    };
    target.addEventListener("pointerdown", (e) => {
      if (id !== null || !isActive()) return;
      id = e.pointerId;
      target.setPointerCapture(id);
      const r = target.getBoundingClientRect();
      ox = centered ? r.left + r.width / 2 : e.clientX;
      oy = centered ? r.top + r.height / 2 : e.clientY;
      move(e);
    });
    target.addEventListener("pointermove", move);
    for (const n of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      target.addEventListener(n, (e) => { if (e.pointerId === id) { id = null; setJoy(0, 0); } });
  };
  pad(el.stick, true);
  pad(el.canvas, false);
  return { release };
}
