import { expect, test } from "vitest";
import { parseClientMessage } from "../packages/protocol/src/index.ts";
const p = (m: unknown) => parseClientMessage(JSON.stringify(m));

test("올바른 메시지를 받는다", () => {
  expect(p({ type: "create", nickname: "민지" })).toEqual({ type: "create", nickname: "민지" });
  expect(p({ type: "join", room: "ABCD2345", nickname: "민지" })).toEqual({ type: "join", room: "ABCD2345", nickname: "민지" });
  expect(p({ type: "start" })).toEqual({ type: "start" });
  expect(p({ type: "rematch" })).toEqual({ type: "rematch" });
  expect(p({ type: "input", seq: 3, x: 0.5, y: 0, action: true })).toEqual({ type: "input", seq: 3, x: 0.5, y: 0, action: true });
});
test("재접속 토큰은 형식이 맞을 때만 넘긴다", () => {
  const resume = "a".repeat(32), join = { type: "join", room: "ABCD2345", nickname: "a" };
  expect(p({ ...join, resume })).toEqual({ ...join, resume });
  expect(p({ ...join, resume: "짧음" })).toEqual(join);
  expect(p({ ...join, resume: 5 })).toEqual(join);
});
test("방 코드는 소문자와 공백을 고쳐 받는다", () => {
  expect(p({ type: "join", room: " abcd2345 ", nickname: "a" })).toMatchObject({ room: "ABCD2345" });
});
test("별명은 앞뒤 공백과 제어 문자를 빼고 10자까지만 받는다", () => {
  expect(p({ type: "create", nickname: "  빵\u0000빵\u202e  이 " })).toMatchObject({ nickname: "빵빵 이" });
  expect(p({ type: "create", nickname: "가나다라마바사아자차카타" })).toMatchObject({ nickname: "가나다라마바사아자차" });
  expect(p({ type: "create", nickname: "🎈".repeat(12) })).toMatchObject({ nickname: "🎈".repeat(10) });
});
test("이동 벡터 길이를 1로 제한한다", () => {
  expect(p({ type: "input", seq: 1, x: 30, y: 40, action: false })).toMatchObject({ x: 0.6, y: 0.8 });
});
test("위치나 크기 같은 추가 값은 버린다", () => {
  expect(p({ type: "input", seq: 1, x: 0, y: 0, action: false, z: 0, hit: true })).toEqual({ type: "input", seq: 1, x: 0, y: 0, action: false });
});
test.each([
  "", "not json", "null", "[]", '{"type":"boom"}', '{"type":"join","room":"ABCD2345"}', '{"type":"join"}', '{"type":"create","nickname":"   "}', '{"type":"create","nickname":7}',
  '{"type":"join","room":"../../etc","nickname":"a"}', '{"type":"join","room":"ABC","nickname":"a"}',
  '{"type":"input","seq":1,"x":"1","y":0,"action":false}', '{"type":"input","seq":1,"x":1e999,"y":0,"action":false}',
  '{"type":"input","seq":-1,"x":0,"y":0,"action":false}', '{"type":"input","seq":1.5,"x":0,"y":0,"action":false}',
  '{"type":"input","seq":1,"x":0,"y":0,"action":1}', '{"type":"input","seq":1,"x":0,"y":0}',
])("잘못된 메시지를 거부한다: %s", (raw) => expect(parseClientMessage(raw)).toBeNull());
