let ac: AudioContext | null = null;
let muted = false;

/** 브라우저는 사용자가 화면을 누른 뒤에만 소리를 허용한다. 누를 때마다 불러도 된다. */
export function unlockSound() {
  if (muted) return;
  try {
    ac ??= new AudioContext();
    void ac.resume();
  } catch { /* 소리 없이도 플레이할 수 있다 */ }
}
export function toggleMute() {
  muted = !muted;
  if (!muted) unlockSound();
  return muted;
}

/** 볼륨이 volume에서 0으로 줄어드는 출구. pan은 -1 왼쪽, 1 오른쪽 */
function fadeOut(ctx: AudioContext, volume: number, seconds: number, pan = 0) {
  const g = ctx.createGain(), p = ctx.createStereoPanner(), t = ctx.currentTime;
  g.gain.setValueAtTime(volume, t);
  g.gain.setValueAtTime(volume, t + seconds * 0.6);
  g.gain.linearRampToValueAtTime(0.0001, t + seconds);
  p.pan.value = pan;
  g.connect(p).connect(ctx.destination);
  return g;
}
let hiss: AudioBuffer | null = null;
/** 바람 새는 소리의 재료 */
function noise(ctx: AudioContext) {
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const n = ctx.createBufferSource();
  n.buffer = hiss;
  n.loop = true;
  return n;
}
/** 입술 떨리는 소리. 톱니파를 빠르게 여닫아 "푸르르" 소리를 만든다. */
function flutter(ctx: AudioContext, to: AudioNode, seconds: number, pitch: [number, number], flaps: [number, number], cutoff: number) {
  const t = ctx.currentTime, o = ctx.createOscillator(), flap = ctx.createOscillator(), depth = ctx.createGain(), gate = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(pitch[0], t);
  o.frequency.exponentialRampToValueAtTime(pitch[1], t + seconds);
  flap.type = "square";
  flap.frequency.setValueAtTime(flaps[0], t);
  flap.frequency.linearRampToValueAtTime(flaps[1], t + seconds);
  depth.gain.value = 0.45;
  gate.gain.value = 0.55;
  flap.connect(depth).connect(gate.gain);
  f.type = "lowpass";
  f.frequency.value = cutoff;
  f.Q.value = 4;
  o.connect(f).connect(gate).connect(to);
  for (const n of [o, flap]) { n.start(t); n.stop(t + seconds); }
  return o;
}

/** 바람 빼는 소리. size가 클수록 낮고 묵직하고, 작으면 높고 짧다. */
export function toot(size: number, volume: number, pan = 0) {
  if (!ac || muted) return;
  const len = 0.16 + size * 0.2, base = 250 - size * 165 + Math.random() * 24;
  flutter(ac, fadeOut(ac, volume, len, pan), len, [base, base * (0.62 + Math.random() * 0.25)], [34 - size * 14, 24 - size * 10], 1300 - size * 750);
}

/** 바늘에 찔린 순간의 "빵!" */
export function pop() {
  if (!ac || muted) return;
  const t = ac.currentTime, n = noise(ac), o = ac.createOscillator();
  n.connect(fadeOut(ac, 0.28, 0.09));
  o.frequency.setValueAtTime(320, t);
  o.frequency.exponentialRampToValueAtTime(50, t + 0.16);
  o.connect(fadeOut(ac, 0.3, 0.17));
  n.start(t); n.stop(t + 0.09);
  o.start(t); o.stop(t + 0.17);
}

/** 찔려서 날아가는 소리. 높게 시작해 바람이 빠질수록 낮고 느려진다. */
export function whee(seconds: number) {
  if (!ac || muted) return;
  const t = ac.currentTime, o = flutter(ac, fadeOut(ac, 0.12, seconds), seconds, [760, 120], [46, 9], 1900);
  // 이리저리 튀는 동안 음이 출렁인다.
  const swing = ac.createOscillator(), depth = ac.createGain(), n = noise(ac), f = ac.createBiquadFilter();
  swing.frequency.value = 3.4;
  depth.gain.value = 260; // 센트
  swing.connect(depth).connect(o.detune);
  f.type = "bandpass";
  f.frequency.setValueAtTime(4200, t);
  f.frequency.exponentialRampToValueAtTime(700, t + seconds);
  n.connect(f).connect(fadeOut(ac, 0.07, seconds));
  for (const s of [swing, n]) { s.start(t); s.stop(t + seconds); }
}

/** 바늘이 빗나가는 소리 */
export function swish() {
  if (!ac || muted) return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(900, t);
  o.frequency.exponentialRampToValueAtTime(140, t + 0.14);
  g.gain.setValueAtTime(0.12, t);
  g.gain.linearRampToValueAtTime(0.001, t + 0.15);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.15);
}
