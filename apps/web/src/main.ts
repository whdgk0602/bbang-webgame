import { CONFIG, DT, TICK_RATE, type FunRecord } from "../../../packages/game/src/index.ts";
import type { ClientMessage, ServerMessage, SnapshotMessage } from "../../../packages/protocol/src/index.ts";
import { createControls } from "./input.ts";
import { between } from "./interpolate.ts";
import { createRenderer, type Ring } from "./render.ts";
import { Predictor } from "./predict.ts";
import { Timeline } from "./timeline.ts";
import { Effects } from "./effects.ts";
import { pop, swish, toggleMute, toot, unlockSound, whee } from "./sound.ts";
import { COLORS, inviteLink, recordLine, resultText } from "./text.ts";

type Msg<T extends ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;
type Screen = "home" | "lobby" | "play" | "result" | "closed";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const setText = (id: string, text: string) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };

let screen: Screen = "home";
let me = "";
let room: Msg<"room"> | null = null;
let lanOrigin: string | undefined;
let final: Msg<"final_result"> | null = null;
let prev: SnapshotMessage | null = null;
let snap: SnapshotMessage | null = null;
let snapAt = 0;
let rings: Ring[] = [];
let pokedAt = -1e9;
const effects = new Effects(matchMedia("(prefers-reduced-motion: reduce)").matches);
let messageUntil = 0;

const member = (id: string) => room?.members.find((m) => m.id === id);
const who = (id: string) => { const m = member(id); return { nickname: m?.nickname ?? "", color: COLORS[(m?.color ?? 0) % COLORS.length]! }; };
const nameOf = (id: string) => (id === me ? "나" : who(id).nickname);
const active = () => screen === "play" || screen === "lobby";

function setScreen(s: Screen) {
  if (screen === s) return;
  screen = s;
  document.body.dataset.screen = s;
  if (!active()) controls.release();
  $("blind").hidden = true;
}
function say(text: string, seconds = 2.2) {
  setText("msg", text);
  messageUntil = performance.now() + seconds * 1000;
}

/* 접속: 끊기면 20초 동안 자리를 지켜 주므로 그 안에 계속 다시 들어간다. */
interface Session { room: string; resume: string; nickname: string }
const loadSession = (): Session | null => { try { return JSON.parse(sessionStorage.getItem("bbang-session") ?? "null"); } catch { return null; } };
const RETRY_FOR = 25_000;

let ws: WebSocket;
let session: Session | null = null;
let lostAt = 0; // 끊긴 시각. 이어져 있으면 0
let heardAt = 0;
let ended = false;

const send = (m: ClientMessage) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

function connect() {
  const socket = (ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`));
  socket.onopen = () => {
    heardAt = performance.now();
    if (session) send({ type: "join", ...session });
  };
  socket.onmessage = (e) => { if (socket === ws) receive(JSON.parse(e.data as string) as ServerMessage); };
  socket.onclose = () => { if (socket === ws) lost(); };
}
function lost() {
  if (ended) return;
  const now = performance.now();
  lostAt ||= now;
  if (now - lostAt > RETRY_FOR) return end("연결이 끊겼어요", "서버가 켜져 있는지, 같은 와이파이인지 확인하고 다시 들어오세요.");
  $("reconnect").hidden = !session;
  setTimeout(connect, 700);
}
function end(title: string, text: string) {
  ended = true;
  $("reconnect").hidden = true;
  setText("closed-title", title);
  setText("closed-text", text);
  setScreen("closed");
}
/** 휴대폰이 잠들었다 깨면 끊긴 줄 모르고 멈춰 있을 수 있다. 소식이 와야 하는 화면에서 조용하면 다시 연결한다. */
function checkSilence(now: number) {
  const expecting = !lostAt && !ended && (screen === "play" || (screen === "lobby" && room?.phase === "lobby"));
  if (!expecting || now - heardAt < 4000) return;
  const old = ws;
  old.onclose = null;
  old.close();
  lost();
}

/* 입력: 서버와 같은 초당 20번으로 끊어, 보내는 즉시 내 화면에도 적용한다. */
const TICK_MS = DT * 1000;
const predictor = new Predictor(), timeline = new Timeline();
let input = { x: 0, y: 0, action: false }, tapped = false, seq = 0, nextTick = 0;
let sent = { x: 0, y: 0, action: false };
const controls = createControls(
  { stick: $("stick"), knob: $("knob"), canvas: $("cv"), act: $("act") },
  active,
  (i) => { input = i; tapped ||= i.action; },
);
function inputTicks(now: number) {
  if (now - nextTick > 500) nextTick = now; // 화면이 멈춰 있던 시간은 따라잡지 않는다
  for (; nextTick <= now; nextTick += TICK_MS) {
    const i = { ...input, action: input.action || tapped };
    tapped = false;
    const same = i.x === sent.x && i.y === sent.y && i.action === sent.action;
    if (!same || i.x || i.y) { sent = i; send({ type: "input", seq: ++seq, ...i }); }
    predictor.tick(i, seq, nextTick);
  }
}
function pump(now: number) {
  if (active() && !lostAt) inputTicks(now);
  checkSilence(now);
}
// 화면 갱신이 느리거나 멈춰도 조작은 제때 보낸다.
setInterval(() => pump(performance.now()), TICK_MS / 2);

/** 라운드나 접속이 바뀌면 지난 위치를 잊는다. */
function forget() {
  prev = snap = null;
  rings = [];
  pokedAt = -1e9;
  predictor.reset();
  timeline.reset();
  effects.clear();
}

/* 시작 화면 */
let invited = new URLSearchParams(location.search).get("room");
const nickname = $<HTMLInputElement>("nickname");
nickname.value = sessionStorage.getItem("bbang-nickname") ?? "";
{ // 새로고침했으면 원래 자리로 바로 돌아간다.
  const saved = loadSession();
  if (saved && saved.room === invited) session = saved;
}
if (invited) {
  setText("home-text", "친구가 초대했어요. 별명만 정하면 바로 들어가요.");
  setText("enter", "참여하기");
}
$("home").onsubmit = (e) => {
  e.preventDefault();
  unlockSound();
  const name = nickname.value.trim();
  if (!name) return;
  sessionStorage.setItem("bbang-nickname", name);
  setText("home-error", ws.readyState === WebSocket.OPEN ? "" : "서버에 연결하는 중이에요. 잠시 뒤 다시 눌러 주세요.");
  send(invited ? { type: "join", room: invited, nickname: name } : { type: "create", nickname: name });
};
$("new-room").onclick = () => { location.href = location.pathname; };

/* 대기실 */
const link = () => (room ? inviteLink(location.origin, room.code, lanOrigin) : "");
function memberChip(m: Msg<"room">["members"][number]) {
  const li = document.createElement("li"), dot = document.createElement("i"), tag = document.createElement("small");
  dot.style.background = COLORS[m.color % COLORS.length]!;
  tag.textContent = [m.id === me && "나", m.id === room!.hostId && "방장", m.bot && "컴퓨터", m.waiting && "대기", m.away && "연결 끊김"].filter(Boolean).join(" · ");
  li.classList.toggle("away", m.away);
  li.append(dot, m.nickname, tag);
  return li;
}
function onRoom(m: Msg<"room">) {
  room = m;
  const host = m.hostId === me, waiting = !!member(me)?.waiting, enough = m.members.filter((q) => !q.away).length >= 2;
  $("members").replaceChildren(...m.members.map(memberChip));
  setText("lobby-title", waiting ? "게임이 진행 중이에요" : "대기실");
  setText("lobby-error", "");
  setText("lobby-text", waiting ? "이번 게임이 끝나면 함께 시작해요."
    : (m.notice === "alone" ? "모두 나가서 대기실로 돌아왔어요. " : "")
      + (!enough ? "링크를 보내 친구를 부르세요. 두 명부터 시작할 수 있어요."
        : host ? (m.members.length < CONFIG.minPlayers ? "컴퓨터 친구 한 명을 채워 시작해요." : "모두 모이면 시작을 누르세요.") : "방장이 시작하기를 기다려요."));
  $("start").hidden = !host || waiting;
  $<HTMLButtonElement>("start").disabled = !enough;
  $<HTMLInputElement>("link").value = link();
  $("rematch").hidden = !host;
  if (m.phase === "lobby" || waiting) {
    if (screen !== "lobby") {
      forget();
      showAction("hider");
      $("ctl").classList.toggle("watching", waiting);
      setScreen("lobby");
    }
  } else if (m.phase === "final") {
    if (final) showFinal();
    else setScreen("lobby"); // 게임이 끝난 뒤 들어온 사람
    if (!final) { setText("lobby-title", "곧 새 게임이 시작돼요"); if (!host) setText("lobby-text", "방장이 다시 하기를 누르면 함께 시작해요."); }
  }
}

/** http로 연 화면에서는 클립보드 기능이 막혀 있어 옛 방식도 함께 쓴다. */
async function copy(text: string, button: HTMLElement) {
  const label = button.textContent!;
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    ok = document.execCommand("copy");
    area.remove();
  }
  button.textContent = ok ? "복사했어요!" : "길게 눌러 복사하세요";
  setTimeout(() => { button.textContent = label; }, 1500);
}
$("copy-link").onclick = () => copy(link(), $("copy-link"));
$<HTMLInputElement>("link").onfocus = (e) => (e.target as HTMLInputElement).select();
$("start").onclick = () => send({ type: room?.phase === "final" ? "rematch" : "start" });
$("rematch").onclick = () => send({ type: "rematch" });
$("copy-result").onclick = () => { if (final) void copy(resultText(final.rows, final.records), $("copy-result")); };
$("reload").onclick = () => location.reload();
$("mute").onclick = () => setText("mute", toggleMute() ? "소리 켜기" : "소리 끄기");
addEventListener("pointerdown", unlockSound);
// 버튼에 초점이 남아 있으면 스페이스바가 바람 빼기 대신 버튼을 누른다.
addEventListener("click", (e) => { if (active() && e.target instanceof HTMLButtonElement) e.target.blur(); });

/* 라운드 */
const ACTIONS = {
  hider: ["바람 빼기", "누르고 있기", "누르고 있으면 바람 빼기"],
  seeker: ["찌르기", "한 번 누르기", "찌르기"],
  ghost: ["가짜 뿌웅", "한 번 누르기", "가짜 뿌웅"],
};
function showAction(role: keyof typeof ACTIONS) {
  const [name, how, key] = ACTIONS[role] as [string, string, string], small = document.createElement("small");
  if ($("act").dataset.role === role) return;
  $("act").dataset.role = role;
  small.textContent = how;
  $("act").replaceChildren(name, small);
  setText("key-act", key);
}
function onRound(m: Msg<"round">) {
  final = null;
  forget();
  const seeker = m.seekerId === me;
  setText("round", `${m.round}/${m.total} 라운드`);
  showAction(seeker ? "seeker" : "hider");
  $("ctl").classList.remove("watching");
  setScreen("play");
  say(seeker ? "곧 찾으러 갑니다" : `술래는 ${nameOf(m.seekerId)}! 얼른 숨으세요`, CONFIG.hideSeconds);
}

function onSnapshot(m: SnapshotMessage) {
  const now = performance.now(), seeker = m.self.role === "seeker";
  prev = snap && snap.tick < m.tick ? snap : null;
  snap = m;
  snapAt = now;
  predictor.reconcile(m.self, m.ackSeq, m.phase);
  timeline.push(m.tick, m.visiblePlayers, now);
  if (prev?.phase === "hiding" && m.phase === "seeking") say(seeker ? "찾으세요!" : "술래가 출발했어요!");
  if (m.self.floating && !prev?.self.floating) say("떠올랐어요! 바람을 빼세요!");

  if (m.phase !== "lobby") showAction(m.self.role);
  if (m.self.role === "ghost" && prev?.self.flying) say("바람 유령이 됐어요! 가짜 뿌웅으로 술래를 속이세요", 5);

  /** 소리가 난 쪽 귀에서 더 크게 들린다. -1 왼쪽, 1 오른쪽 */
  const side = (x: number) => Math.max(-0.8, Math.min(0.8, (x - m.self.x) / 400));
  for (const n of m.noises) {
    const far = Math.hypot(n.x - m.self.x, n.y - m.self.y);
    const size = Math.max(0, (n.radius - CONFIG.noiseBase) / CONFIG.noisePerSize) ** (1 / CONFIG.noiseExponent);
    rings.push({ x: n.x, y: n.y, radius: n.radius, born: now, size });
    toot(size, Math.max(0.03, 0.16 - far / 5000), side(n.x));
  }
  for (const e of m.events) {
    if (e.type === "caught") {
      const at = [m.self, ...m.visiblePlayers].find((p) => p.id === e.id);
      if (at) effects.pop(at.x, at.y, now);
      pop();
      whee(CONFIG.flySeconds);
      say(e.id === me ? "들켰다아아아" : seeker ? `${nameOf(e.id)} 잡았다!` : `${nameOf(e.id)} 날아갔다!`, 3);
    }
    if (e.type === "poke") {
      pokedAt = now;
      if (!e.hit) { swish(); say(seeker ? "빗나갔어요! 바늘 하나를 잃었어요" : "술래의 바늘이 빗나갔어요!"); }
    }
  }
}

function row(o: { id: string; left: string; name: string; note: string; value: string; color: string }) {
  const li = document.createElement("li"), dot = document.createElement("i");
  const span = (c: string, t: string) => { const s = document.createElement(c === "note" ? "small" : "span"); s.className = c; s.textContent = t; return s; };
  if (o.id === me) li.className = "me";
  dot.style.background = o.color;
  li.append(span("rank", o.left), dot, span("name", o.name), span("note", o.note), span("total", o.value));
  return li;
}

function showRecords(records: FunRecord[], name: (id: string) => string) {
  $("records").replaceChildren(...records.map((r) => {
    const line = recordLine(r, name), li = document.createElement("li");
    for (const [tag, text] of [["small", line.title], ["b", line.who], ["span", line.value]] as const) {
      const el = document.createElement(tag);
      el.textContent = text;
      li.append(el);
    }
    return li;
  }));
}

function onRoundResult(m: Msg<"round_result">) {
  const hiders = m.rows.filter((r) => r.id !== m.seekerId), alive = hiders.filter((r) => !r.caught).length;
  setText("result-title", alive ? `${alive}명이 살아남았어요!` : "모두 날아갔어요!");
  setText("result-text", `${m.round}/${m.total} 라운드 · 술래 ${nameOf(m.seekerId)} · ${hiders.length}명 중 ${hiders.length - alive}명 잡음`);
  $("rows").replaceChildren(...[...m.rows].sort((a, b) => b.total - a.total).map((r) => {
    const bot = member(r.id)?.bot;
    return row({
      id: r.id, left: `+${r.gained}`, name: nameOf(r.id), color: who(r.id).color,
      note: [bot && "컴퓨터", r.id === m.seekerId ? "술래" : r.caught ? "날아감" : "생존"].filter(Boolean).join(" · "), value: bot ? "" : `${r.total}점`,
    });
  }));
  showRecords(m.records, nameOf);
  setText("result-note", m.round < m.total ? "곧 다음 라운드가 시작돼요." : "곧 최종 결과가 나와요.");
  $("copy-result").parentElement!.hidden = true;
  setScreen("result");
}

function showFinal() {
  const top = final!.rows.filter((r) => r.rank === 1);
  setText("result-title", top.length > 1 ? "공동 우승!" : top[0]?.id === me ? "내가 우승!" : `${top[0]?.nickname ?? ""} 우승!`);
  setText("result-text", "");
  $("rows").replaceChildren(...final!.rows.map((r) => row({ id: r.id, left: `${r.rank}위`, name: r.nickname, note: r.id === me ? "나" : "", value: `${r.total}점`, color: COLORS[r.color % COLORS.length]! })));
  showRecords(final!.records, (id) => final!.rows.find((r) => r.id === id)?.nickname ?? "");
  setText("result-note", room?.hostId === me ? "" : "방장이 다시 하기를 누르면 바로 시작해요.");
  $("copy-result").parentElement!.hidden = false;
  setScreen("result");
}

function receive(m: ServerMessage) {
  heardAt = performance.now();
  switch (m.type) {
    case "joined":
      me = m.id;
      lanOrigin = m.lanOrigin;
      session = { room: m.room, resume: m.resume, nickname: nickname.value.trim() || session?.nickname || "" };
      sessionStorage.setItem("bbang-session", JSON.stringify(session));
      lostAt = 0;
      seq = 0;
      sent = { x: 0, y: 0, action: false };
      forget();
      $("reconnect").hidden = true;
      // 새로고침하거나 주소를 복사해도 같은 방으로 오게 한다.
      invited = m.room;
      history.replaceState(null, "", `?room=${m.room}`);
      nickname.blur();
      break;
    case "room": onRoom(m); break;
    case "round": onRound(m); break;
    case "snapshot": onSnapshot(m); break;
    case "round_result": onRoundResult(m); break;
    case "final_result": final = m; break; // 이어서 오는 room 메시지에서 보여준다
    case "error":
      if (m.code === "replaced") { end("다른 창에서 이어서 하고 있어요", "여기서 계속하려면 다시 들어오세요."); break; }
      if (m.code === "idle") { end("잠시 쉬고 있어요", "10분 동안 조작이 없어서 연결을 끊었어요. 다시 들어오면 이어서 할 수 있어요."); break; }
      if (m.code === "room_not_found" && session) {
        // 서버가 다시 시작했거나 방이 지워졌다. 별명은 두고 처음 화면으로 돌아간다.
        session = room = null;
        lostAt = 0;
        sessionStorage.removeItem("bbang-session");
        $("reconnect").hidden = true;
        invited = null;
        history.replaceState(null, "", location.pathname);
        setText("home-text", "방이 없어졌어요. 새 방을 만들고 친구들에게 링크를 다시 보내 주세요.");
        setText("enter", "방 만들기");
        setScreen("home");
        break;
      }
      setText(room ? "lobby-error" : "home-error", m.message);
      if (m.code === "room_not_found" || m.code === "room_full") $("new-room").hidden = false;
  }
}

/* 그리기 */
function updateHud(s: SnapshotMessage, now: number) {
  const seeker = s.self.role === "seeker", ghost = s.self.role === "ghost", hiding = s.phase === "hiding";
  const left = s.endsAtTick === undefined ? null : Math.max(0, Math.ceil((s.endsAtTick - s.tick) / TICK_RATE));
  $("blind").hidden = !(hiding && seeker);
  setText("count", String(left ?? ""));
  setText("time", left === null ? "끝!" : hiding ? `술래 출발 ${left}` : `${left}초`);
  setText("info", `${s.aliveCount}명 숨음 · 바늘 ${s.needles}`);
  const z = s.self.size ?? 0;
  const wait = s.haunt?.readyIn ?? 0;
  const fill = ghost ? 1 - wait / CONFIG.ghostNoiseCooldown : seeker ? (s.needles ? 1 - (s.pokeIn ?? 0) / CONFIG.pokeCooldown : 0) : z;
  $("fill").style.transform = `scaleX(${fill})`;
  $("fill").style.background = ghost ? (s.haunt?.tooClose ? "#ff4f6d" : "#b388ff") : !seeker && z > 0.8 ? "#ff4f6d" : !seeker && z > 0.55 ? "#ffd23f" : "#7fe0b8";
  setText("gauge-label", ghost ? (wait ? `가짜 뿌웅 ${Math.ceil(wait)}초 뒤` : s.haunt?.tooClose ? "친구와 너무 가까워요. 조금 떨어지세요" : "가짜 뿌웅 준비") : !seeker ? "몸속 바람" : s.needles ? "찌르기 준비" : "바늘이 없어요. 보이는 사람에게 직접 닿으세요");
  if (now > messageUntil) setText("msg", ghost ? "벽을 통과하는 유령이에요. 친구에게서 떨어져 술래를 속이세요" : "");
}

/** PC에서는 조작 안내가 맵 위에 겹치므로 그만큼을 카메라에서 뺀다. */
function inset() {
  if (!active()) return { top: 0, bottom: 0 };
  const map = $("room").getBoundingClientRect(), ctl = $("ctl").getBoundingClientRect(), hud = $("hud").getBoundingClientRect();
  return { top: screen === "play" ? hud.bottom - map.top + 6 : 0, bottom: ctl.top < map.bottom ? map.bottom - ctl.top + 8 : 0 };
}

const draw = createRenderer($<HTMLCanvasElement>("cv"));
function frame() {
  const now = performance.now();
  pump(now);
  rings = rings.filter((r) => now - r.born < 1500);
  if (snap) {
    const k = Math.min(1, (now - snapAt) / (DT * 1000));
    const smooth = between(prev?.self, snap.self, k), mine = snap.self.flying ? null : predictor.view(now);
    const self = mine ? { ...smooth, ...mine } : smooth, others = timeline.sample(now);
    effects.trail([...others, self], now);
    draw({ self, others, focus: self, effects, who, rings, pokedAt, inset: inset() }, now);
    if (screen === "play") updateHud(snap, now);
  } else draw({ self: null, others: [], focus: null, effects, who, rings, pokedAt, inset: inset() }, now);
  requestAnimationFrame(frame);
}
connect();
frame();
