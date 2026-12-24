import { randomInt } from "node:crypto";
import { CONFIG, type GameConfig } from "../../../packages/game/src/index.ts";
import { ROOM_ALPHABET, parseClientMessage, type ServerMessage } from "../../../packages/protocol/src/index.ts";
import { Bucket } from "./limits.ts";
import { Room } from "./room.ts";

export interface Connection {
  ip: string;
  send(text: string): void;
  close(reason: string): void;
}

const MAX_ROOMS = 200;
const MAX_CONNECTIONS_PER_IP = 30; // 한 집이나 학교에서 여러 명이 같은 주소를 쓴다
const IDLE_MS = 10 * 60_000; // 켜 둔 채 잊은 창이 전송량을 계속 쓰지 않게 한다
const EMPTY_ROOM_TICKS = 2400; // 2분

export const sendTo = (c: Connection, m: ServerMessage) => c.send(JSON.stringify(m));
const newCode = () => Array.from({ length: 8 }, () => ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]).join("");

/** 익명 집계. 숫자 말고는 아무것도 남기지 않는다. */
export interface Counts { rooms: number; games: number; rematches: number }

/** 접속을 방에 연결하고 모든 방을 진행시킨다. 호출 제한도 여기서 한다. */
export class Hub {
  readonly rooms = new Map<string, Room>();
  readonly counts: Counts = { rooms: 0, games: 0, rematches: 0 };
  #heardAt = new Map<Connection, number>();
  #where = new Map<Connection, Room>();
  #traffic = new Map<Connection, Bucket>();
  #perIp = new Map<string, number>();
  #creations = new Map<string, Bucket>();
  #seed: number;
  #config: GameConfig;
  #lanOrigin: string | undefined;
  #now: () => number;

  constructor(o: { seed: number; config?: GameConfig; lanOrigin?: string; now?: () => number }) {
    this.#seed = o.seed;
    this.#config = o.config ?? CONFIG;
    this.#lanOrigin = o.lanOrigin;
    this.#now = o.now ?? (() => performance.now());
  }

  /** 받아들이면 true */
  connect(c: Connection): boolean {
    const n = this.#perIp.get(c.ip) ?? 0;
    if (n >= MAX_CONNECTIONS_PER_IP) return false;
    this.#perIp.set(c.ip, n + 1);
    // 정상 입력은 초당 20번이다. 막혔던 네트워크가 풀리며 몰려오는 것은 받아 준다.
    this.#traffic.set(c, new Bucket(40, 120, this.#now()));
    this.#heardAt.set(c, this.#now());
    return true;
  }

  disconnect(c: Connection) {
    this.#where.get(c)?.disconnect(c);
    this.#where.delete(c);
    this.#heardAt.delete(c);
    if (!this.#traffic.delete(c)) return;
    const n = this.#perIp.get(c.ip)! - 1;
    if (n) this.#perIp.set(c.ip, n); else this.#perIp.delete(c.ip);
  }

  receive(c: Connection, raw: string) {
    const bucket = this.#traffic.get(c);
    if (bucket && !bucket.take(this.#now())) return c.close("too many messages");
    if (bucket) this.#heardAt.set(c, this.#now());
    const m = parseClientMessage(raw);
    if (!m) return sendTo(c, { type: "error", code: "bad_message", message: "알 수 없는 요청이에요." });
    const here = this.#where.get(c);
    if (m.type !== "create" && m.type !== "join") return here?.receive(c, m);
    if (here) return;

    let room: Room | undefined;
    if (m.type === "create") {
      if (this.rooms.size >= MAX_ROOMS || !this.#mayCreate(c.ip))
        return sendTo(c, { type: "error", code: "busy", message: "방을 너무 많이 만들었어요. 잠시 뒤 다시 해 주세요." });
      let code = newCode();
      while (this.rooms.has(code)) code = newCode();
      room = new Room(code, this.#seed++, this.#config, this.counts);
      this.rooms.set(code, room);
      this.counts.rooms++;
    } else {
      room = this.rooms.get(m.room);
      if (!room) return sendTo(c, { type: "error", code: "room_not_found", message: "방이 없어졌어요. 새 방을 만들어 주세요." });
      const old = m.resume && room.resume(c, m.resume, this.#lanOrigin);
      if (old) {
        this.#where.set(c, room);
        if (old.connection) {
          this.#where.delete(old.connection);
          sendTo(old.connection, { type: "error", code: "replaced", message: "다른 창에서 이어서 하고 있어요." });
          old.connection.close("replaced");
        }
        return;
      }
      if (room.isFull) return sendTo(c, { type: "error", code: "room_full", message: `방이 꽉 찼어요. 최대 ${this.#config.maxPlayers}명이에요.` });
    }
    this.#where.set(c, room);
    room.join(c, m.nickname, this.#lanOrigin);
  }

  tick() {
    if (this.#heardAt.size) {
      const now = this.#now();
      for (const [c, at] of this.#heardAt) if (now - at > IDLE_MS) {
        sendTo(c, { type: "error", code: "idle", message: "오래 조작이 없어서 연결을 쉬고 있어요." });
        c.close("idle");
        this.disconnect(c);
      }
    }
    for (const [code, room] of this.rooms) {
      room.tick();
      if (room.emptyTicks > EMPTY_ROOM_TICKS) this.rooms.delete(code);
    }
  }

  /** 한 주소에서 1분에 10개까지 */
  #mayCreate(ip: string): boolean {
    const now = this.#now();
    if (this.#creations.size > 1000) for (const [k, b] of this.#creations) if (b.isFull(now)) this.#creations.delete(k);
    let bucket = this.#creations.get(ip);
    if (!bucket) this.#creations.set(ip, (bucket = new Bucket(10 / 60, 10, now)));
    return bucket.take(now);
  }
}
