import type { FunRecord } from "../../../packages/game/src/index.ts";
import type { ServerMessage } from "../../../packages/protocol/src/index.ts";

export const COLORS = ["#ff4f6d", "#38b6ff", "#7ed957", "#b388ff", "#ff9f40", "#2ed3c0", "#f58ad8", "#c9b45a"];

/** localhost 주소는 남에게 보내도 열리지 않으므로 같은 와이파이에서 열 수 있는 주소로 바꾼다. */
export function inviteLink(origin: string, room: string, lanOrigin?: string): string {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin);
  return `${local && lanOrigin ? lanOrigin : origin}/?room=${room}`;
}

type Final = Extract<ServerMessage, { type: "final_result" }>;

/** 소리 크기(0~1)에 맞는 글자. 소리를 끄고도 웃을 수 있게 물결 옆에 띄운다. */
export const tootText = (size: number) => (size < 0.2 ? "뽁" : size < 0.45 ? "뿌웅" : size < 0.75 ? "뿌우웅" : "뿌우우웅!");

const RECORDS = {
  held: { icon: "😤", title: "가장 오래 참은 사람", value: (v: number) => `${v}초` },
  loud: { icon: "💨", title: "가장 크게 뀐 사람", value: (v: number) => `크기 ${v}%` },
  fast: { icon: "🚀", title: "가장 빨리 날아간 사람", value: (v: number) => `${v}초` },
};
export function recordLine(r: FunRecord, name: (id: string) => string) {
  const k = RECORDS[r.kind];
  return { title: k.title, who: r.ids.map(name).join(", "), value: k.value(r.value) };
}

export function resultText(rows: Final["rows"], records: FunRecord[] = []): string {
  const medal = ["", "🥇", "🥈", "🥉"], name = (id: string) => rows.find((r) => r.id === id)?.nickname ?? "";
  const lines = records.map((r) => { const t = recordLine(r, name); return `${RECORDS[r.kind].icon} ${t.title}: ${t.who} (${t.value})`; });
  return ["🎈 빵빵 숨바꼭질 결과", ...rows.map((r) => `${medal[r.rank] ?? `${r.rank}위`} ${r.nickname} ${r.total}점`), ...(lines.length ? ["", ...lines] : [])].join("\n");
}
