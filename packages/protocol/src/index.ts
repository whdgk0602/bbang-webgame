import type { FunRecord, GameView, RoundSummary } from "../../game/src/index.ts";

export type ClientMessage =
  | { type: "create"; nickname: string }
  /** resume: 끊겼다 돌아온 사람이 자기 자리를 되찾는 토큰 */
  | { type: "join"; room: string; nickname: string; resume?: string }
  | { type: "start" }
  | { type: "rematch" }
  | { type: "input"; seq: number; x: number; y: number; action: boolean };

export interface MemberView {
  id: string;
  nickname: string;
  color: number;
  bot: boolean;
  /** 게임 중에 들어와 다음 게임을 기다린다. */
  waiting: boolean;
  /** 연결이 끊겨 컴퓨터가 대신하고 있다. */
  away: boolean;
}

export type SnapshotMessage = { type: "snapshot"; ackSeq: number } & GameView;

export type ServerMessage =
  /** lanOrigin: 같은 와이파이에서 열 수 있는 주소. localhost로 연 방장이 초대 링크를 만들 때 쓴다. */
  | { type: "joined"; room: string; id: string; resume: string; lanOrigin?: string }
  | { type: "room"; code: string; hostId: string; phase: "lobby" | "playing" | "final"; members: MemberView[]; notice?: "alone" }
  | { type: "round"; round: number; total: number; seekerId: string }
  | SnapshotMessage
  | ({ type: "round_result"; round: number; total: number } & RoundSummary)
  | { type: "final_result"; rows: { id: string; nickname: string; color: number; total: number; rank: number }[]; records: FunRecord[] }
  | { type: "error"; code: "bad_message" | "room_not_found" | "room_full" | "not_enough" | "busy" | "replaced" | "idle"; message: string };

export const MAX_MESSAGE_BYTES = 512;

/** 0과 O, 1과 I와 L처럼 헷갈리는 글자를 뺐다. */
export const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ROOM_CODE = new RegExp(`^[${ROOM_ALPHABET}]{8}$`);

const RESUME = /^[\w-]{32}$/;

/** 제어 문자와 글자 방향을 바꾸는 문자를 빼고 10자로 자른다. */
function cleanNickname(v: unknown): string {
  if (typeof v !== "string") return "";
  return [...v.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim()].slice(0, 10).join("").trim();
}

/** 형식이 틀리면 null. 알려진 값만 새 객체에 옮겨 담는다. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== "object" || m === null) return null;
  if (m.type === "start") return { type: "start" };
  if (m.type === "rematch") return { type: "rematch" };
  if (m.type === "create" || m.type === "join") {
    const nickname = cleanNickname(m.nickname);
    if (!nickname) return null;
    if (m.type === "create") return { type: "create", nickname };
    const room = typeof m.room === "string" ? m.room.trim().toUpperCase() : "";
    if (!ROOM_CODE.test(room)) return null;
    return { type: "join", room, nickname, ...(typeof m.resume === "string" && RESUME.test(m.resume) ? { resume: m.resume } : {}) };
  }
  if (m.type === "input") {
    const { seq, x, y, action } = m;
    if (!Number.isSafeInteger(seq) || (seq as number) < 0 || typeof action !== "boolean") return null;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const k = Math.max(1, Math.hypot(x, y));
    return { type: "input", seq: seq as number, x: x / k, y: y / k, action };
  }
  return null;
}
