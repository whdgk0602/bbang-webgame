import { randomBytes } from "node:crypto";
import {
  Match, addHider, createPractice, removeHider, stepGame, viewFor,
  type GameConfig, type GameState, type Input,
} from "../../../packages/game/src/index.ts";
import type { ClientMessage, MemberView, ServerMessage } from "../../../packages/protocol/src/index.ts";
import { sendTo, type Connection, type Counts } from "./hub.ts";

interface Member {
  id: string; nickname: string; color: number; resume: string;
  /** 끊겼으면 null. holdTicks가 다 되기 전에 돌아오면 자리를 되찾는다. */
  connection: Connection | null; holdTicks: number;
  input: Input; tapped: boolean; seq: number;
}

const HOLD_TICKS = 400; // 20초
const still = (): Input => ({ x: 0, y: 0, action: false });

const BOT_NAMES = ["뚱이", "볼록", "퐁퐁"];

export class Room {
  phase: "lobby" | "playing" | "final" = "lobby";
  match: Match | null = null;
  emptyTicks = 0;
  readonly code: string;
  #members: Member[] = [];
  /** 이번 게임에 나온 모든 사람. 나간 사람과 컴퓨터도 게임이 끝날 때까지 이름을 남긴다. */
  #roster: Omit<MemberView, "bot" | "waiting" | "away">[] = [];
  #final: Extract<ServerMessage, { type: "final_result" }> | null = null;
  #practice: GameState;
  #nextId = 1;
  #seed: number;
  #config: GameConfig;

  readonly #counts: Counts;

  constructor(code: string, seed: number, config: GameConfig, counts: Counts) {
    this.#counts = counts;
    this.code = code;
    this.#seed = seed;
    this.#config = config;
    this.#practice = createPractice(seed, config);
  }

  get isFull() { return this.#members.length >= this.#config.maxPlayers; }

  join(connection: Connection, nickname: string, lanOrigin?: string) {
    const id = `p${this.#nextId++}`, resume = randomBytes(24).toString("base64url");
    this.#members.push({ id, nickname, color: this.#freeColor(), resume, connection, holdTicks: 0, input: still(), tapped: false, seq: -1 });
    if (this.phase === "lobby") addHider(this.#practice, id);
    this.emptyTicks = 0;
    sendTo(connection, { type: "joined", room: this.code, id, resume, ...(lanOrigin ? { lanOrigin } : {}) });
    this.#announce();
  }

  /** 토큰이 맞으면 자리를 돌려주고, 지금까지의 화면을 다시 보낸다. 전에 쓰던 연결을 알려준다. */
  resume(connection: Connection, token: string, lanOrigin?: string): { connection: Connection | null } | null {
    const me = this.#members.find((m) => m.resume === token);
    if (!me) return null;
    const old = me.connection;
    Object.assign(me, { connection, holdTicks: 0, input: still(), tapped: false, seq: -1 });
    this.match?.setAway(me.id, false);
    sendTo(connection, { type: "joined", room: this.code, id: me.id, resume: token, ...(lanOrigin ? { lanOrigin } : {}) });
    if (this.phase === "final" && this.#final?.rows.some((r) => r.id === me.id)) sendTo(connection, this.#final);
    this.#announce();
    if (this.#players().includes(me)) {
      sendTo(connection, this.#roundMessage());
      if (this.match!.resting) sendTo(connection, this.#resultMessage());
    }
    return { connection: old };
  }

  /** 연결이 끊기면 20초 동안 자리를 지키고 컴퓨터가 대신한다. */
  disconnect(connection: Connection) {
    const me = this.#members.find((m) => m.connection === connection);
    if (!me) return;
    Object.assign(me, { connection: null, holdTicks: HOLD_TICKS, input: still(), tapped: false });
    this.match?.setAway(me.id, true);
    this.#announce();
  }

  #remove(gone: Member) {
    this.#members = this.#members.filter((m) => m !== gone);
    removeHider(this.#practice, gone.id);
    if (this.phase === "playing") {
      this.match!.replaceWithBot(gone.id);
      if (this.#players().length < 2) return this.#toLobby();
    } else if (this.phase === "final" && this.#members.length < 2) return this.#toLobby();
    this.#announce();
  }

  receive(connection: Connection, m: Exclude<ClientMessage, { type: "create" | "join" }>) {
    const me = this.#members.find((q) => q.connection === connection)!;
    if (m.type === "input") {
      if (m.seq <= me.seq) return;
      me.seq = m.seq;
      me.input = { x: m.x, y: m.y, action: m.action };
      me.tapped ||= m.action;
      return;
    }
    if (me !== this.#members[0] || this.phase !== (m.type === "start" ? "lobby" : "final")) return;
    if (this.#members.filter((m) => m.connection).length < 2) return sendTo(connection, { type: "error", code: "not_enough", message: "두 명부터 시작할 수 있어요." });
    if (m.type === "rematch") this.#counts.rematches++;
    this.#start();
  }

  tick() {
    for (const m of [...this.#members]) if (!m.connection && --m.holdTicks <= 0) this.#remove(m);
    if (!this.#members.length) { this.emptyTicks++; return; }
    if (this.phase === "lobby") {
      stepGame(this.#practice, this.#takeInputs());
      this.#sendViews(this.#practice, this.#members);
    } else if (this.phase === "playing") {
      const m = this.match!, resting = m.resting;
      const event = m.step(this.#takeInputs());
      if (!resting || event === "round_start") {
        if (event === "round_start") this.#announceRound();
        else this.#sendViews(m.game, this.#players());
      }
      if (event === "round_over") this.#toPlayers(this.#resultMessage());
      if (event === "final") this.#finish();
    }
  }

  #start() {
    const used = new Set(this.#members.map((m) => m.color));
    const spare = Array.from({ length: this.#config.maxPlayers }, (_, i) => i).filter((c) => !used.has(c));
    this.match = new Match({ seed: this.#seed++, humans: this.#members.map((m) => m.id), config: this.#config });
    this.#roster = [
      ...this.#members.map(({ id, nickname, color }) => ({ id, nickname, color })),
      ...this.match.players.filter((p) => p.bot).map((p, i) => ({ id: p.id, nickname: BOT_NAMES[i % BOT_NAMES.length]!, color: spare[i]! })),
    ];
    for (const m of this.#members) {
      m.tapped = false;
      if (!m.connection) this.match.setAway(m.id, true);
    }
    this.#final = null;
    this.phase = "playing";
    this.#announce();
    this.#announceRound();
  }

  #finish() {
    const rows = this.match!.ranking().map((r) => {
      const { nickname, color } = this.#roster.find((q) => q.id === r.id)!;
      return { ...r, nickname, color };
    });
    this.phase = "final";
    this.#counts.games++;
    this.#final = { type: "final_result", rows, records: this.match!.records() };
    this.#toPlayers(this.#final);
    this.match = null;
    this.#announce();
  }

  /** 혼자 남으면 게임을 접고 대기실로 간다. */
  #toLobby() {
    this.phase = "lobby";
    this.match = null;
    this.#practice = createPractice(this.#seed++, this.#config);
    for (const m of this.#members) addHider(this.#practice, m.id);
    this.#announce("alone");
  }

  /** 지금 게임에 참여 중인 접속자 */
  #players() {
    return this.#members.filter((m) => this.match?.players.some((p) => p.id === m.id));
  }

  #takeInputs() {
    const inputs: Record<string, Input> = {};
    for (const m of this.#members) {
      // 틱 사이에 짧게 눌렀다 뗀 것도 한 틱은 눌린 것으로 친다.
      inputs[m.id] = { ...m.input, action: m.input.action || m.tapped };
      m.tapped = false;
    }
    return inputs;
  }

  #sendViews(g: GameState, to: Member[]) {
    for (const m of to) if (m.connection) sendTo(m.connection, { type: "snapshot", ackSeq: m.seq, ...viewFor(g, m.id) });
  }
  #toPlayers(m: ServerMessage) {
    for (const p of this.#players()) if (p.connection) sendTo(p.connection, m);
  }
  #announceRound() {
    this.#toPlayers(this.#roundMessage());
  }
  #roundMessage(): ServerMessage {
    const m = this.match!;
    return { type: "round", round: m.round + 1, total: m.totalRounds, seekerId: m.seekerId };
  }
  #resultMessage(): ServerMessage {
    const m = this.match!;
    return { type: "round_result", round: m.round + 1, total: m.totalRounds, ...m.lastRound! };
  }

  #announce(notice?: "alone") {
    if (!this.#members.length) return;
    const playing = this.phase === "playing", inGame = playing ? this.#roster : [];
    const away = (id: string) => this.#members.some((m) => m.id === id && !m.connection);
    const members: MemberView[] = [
      ...inGame.map((r) => ({ ...r, bot: this.match!.players.find((p) => p.id === r.id)!.bot, waiting: false, away: away(r.id) })),
      ...this.#members.filter((m) => !inGame.some((r) => r.id === m.id)).map(({ id, nickname, color }) => ({ id, nickname, color, bot: false, waiting: playing, away: away(id) })),
    ];
    for (const m of this.#members) if (m.connection)
      sendTo(m.connection, { type: "room", code: this.code, hostId: this.#members[0]!.id, phase: this.phase, members, ...(notice ? { notice } : {}) });
  }

  #freeColor() {
    const used = new Set(this.#members.map((m) => m.color));
    let c = 0;
    while (used.has(c)) c++;
    return c;
  }
}
