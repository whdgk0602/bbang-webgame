import { expect, test } from "vitest";
import { inviteLink, recordLine, resultText, tootText } from "../apps/web/src/text.ts";

test("localhost로 연 방장의 초대 링크는 같은 와이파이에서 열리는 주소다", () => {
  expect(inviteLink("http://localhost:3000", "ABCD2345", "http://192.168.0.9:3000")).toBe("http://192.168.0.9:3000/?room=ABCD2345");
  expect(inviteLink("http://localhost:3000", "ABCD2345")).toBe("http://localhost:3000/?room=ABCD2345");
  expect(inviteLink("https://bbang.example", "ABCD2345", "http://192.168.0.9:3000")).toBe("https://bbang.example/?room=ABCD2345");
});
test("결과 문구는 순위대로 나오고 동점은 같은 메달이다", () => {
  const r = (nickname: string, total: number, rank: number) => ({ id: nickname, nickname, color: 0, total, rank });
  expect(resultText([r("가", 90, 1), r("나", 90, 1), r("다", 10, 3), r("라", 5, 4)])).toBe("🎈 빵빵 숨바꼭질 결과\n🥇 가 90점\n🥇 나 90점\n🥉 다 10점\n4위 라 5점");
});

test("소리가 클수록 뿌웅이 길어진다", () => {
  const all = [0.05, 0.3, 0.6, 0.95].map(tootText);
  for (let i = 1; i < all.length; i++) expect(all[i]!.length).toBeGreaterThan(all[i - 1]!.length);
});
test("기록 문구에 이름과 값이 들어가고 동점은 함께 적는다", () => {
  const name = (id: string) => id.toUpperCase();
  expect(recordLine({ kind: "held", ids: ["a", "b"], value: 9.5 }, name)).toEqual({ title: "가장 오래 참은 사람", who: "A, B", value: "9.5초" });
  expect(recordLine({ kind: "loud", ids: ["a"], value: 93 }, name)).toMatchObject({ title: "가장 크게 뀐 사람", value: "크기 93%" });
  expect(recordLine({ kind: "fast", ids: ["a"], value: 3 }, name)).toMatchObject({ title: "가장 빨리 날아간 사람", value: "3초" });
});
test("결과 문구 끝에 기록을 붙인다", () => {
  const rows = [{ id: "a", nickname: "가", color: 0, total: 9, rank: 1 }];
  expect(resultText(rows, [{ kind: "loud", ids: ["a"], value: 93 }])).toBe("🎈 빵빵 숨바꼭질 결과\n🥇 가 9점\n\n💨 가장 크게 뀐 사람: 가 (크기 93%)");
});
