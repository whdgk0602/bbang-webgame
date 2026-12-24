import { describe, expect, test } from "vitest";
import { CONFIG, COVERS, DT, Match, createGame, roundStats, pickRecords, stepGame, type Input } from "../packages/game/src/index.ts";

const act: Input = { x: 0, y: 0, action: true };
function seeking(ids: string[]) {
  const g = createGame({ seed: 1, seekerId: "s", hiderIds: ids });
  while (g.phase === "hiding") stepGame(g, {});
  g.hiders.forEach((h, i) => Object.assign(h, { x: COVERS[i]!.x, y: COVERS[i]!.y }));
  return g;
}
const run = (g: ReturnType<typeof createGame>, s: number, i = {}) => { for (let k = 0; k < Math.round(s / DT); k++) stepGame(g, i); };
const S = (held: number, loud: number, fast: number | null) => ({ held, loud, fast });

describe("한 라운드의 기록", () => {
  test("가장 길게 참은 시간과 가장 크게 뀐 크기를 잰다", () => {
    const g = seeking(["a"]);
    run(g, 6);
    run(g, 1, { a: act });
    run(g, 3);
    expect(roundStats(g).a!.held).toBeCloseTo(6, 1);
    expect(roundStats(g).a!.loud).toBe(51); // 6초 × 0.085
    expect(roundStats(g).a!.fast).toBeNull();
  });
  test("떠오른 뒤에는 참은 시간이 늘지 않는다", () => {
    const g = seeking(["a"]);
    run(g, 30);
    expect(roundStats(g).a!.held).toBeCloseTo(11.8, 1);
  });
  test("잡힌 사람은 버틴 시간이 남고, 유령의 가짜 소리는 기록에 들어가지 않는다", () => {
    const g = seeking(["a", "b"]);
    run(g, 4);
    g.hiders[0]!.status = "ghost";
    g.hiders[0]!.x = 250;
    run(g, 2, { a: act });
    expect(roundStats(g).a).toMatchObject({ loud: 0, fast: 4 });
  });
  test("술래의 기록은 없다", () => expect(roundStats(seeking(["a"])).s).toBeUndefined());
});

describe("기록 뽑기", () => {
  test("참기와 소리는 큰 사람, 날아가기는 빠른 사람", () => {
    expect(pickRecords({ a: S(5, 90, 12), b: S(9, 40, 3), c: S(1, 10, null) })).toEqual([
      { kind: "held", ids: ["b"], value: 9 }, { kind: "loud", ids: ["a"], value: 90 }, { kind: "fast", ids: ["b"], value: 3 },
    ]);
  });
  test("동점은 함께 올리고, 아무도 하지 않은 것은 뺀다", () => {
    expect(pickRecords({ a: S(5, 0, null), b: S(5, 0, null) })).toEqual([{ kind: "held", ids: ["a", "b"], value: 5 }]);
    expect(pickRecords({})).toEqual([]);
  });
});

describe("게임 전체", () => {
  const config = { ...CONFIG, hideSeconds: 0.5, seekSeconds: 5, resultSeconds: 0.2 };
  function play(m: Match, until: (e: string | null) => boolean, input: Record<string, Input> = {}) {
    const rounds = [];
    for (let i = 0; i < 5000; i++) { const e = m.step(input); if (e === "round_over") rounds.push(m.lastRound!.records); if (until(e)) return rounds; }
    throw new Error("끝나지 않음");
  }
  test("컴퓨터 친구는 기록에 올리지 않는다", () => {
    const m = new Match({ seed: 1, humans: ["a", "b"], config });
    const rounds = play(m, (e) => e === "final");
    expect(rounds).toHaveLength(2);
    for (const r of rounds) { expect(r.length).toBeGreaterThan(0); for (const q of r) for (const id of q.ids) expect(["a", "b"]).toContain(id); }
  });
  test("마지막에는 모든 라운드 중 가장 좋은 기록을 보여준다", () => {
    const m = new Match({ seed: 2, humans: ["a", "b", "c"], config });
    const rounds = play(m, (e) => e === "final"), best = (k: string) => Math.max(...rounds.flat().filter((r) => r.kind === k).map((r) => r.value));
    expect(m.records().find((r) => r.kind === "held")!.value).toBe(best("held"));
  });
  test("나간 사람은 최종 기록에서 뺀다", () => {
    const m = new Match({ seed: 2, humans: ["a", "b", "c"], config });
    play(m, (e) => e === "round_over");
    m.replaceWithBot("a");
    play(m, (e) => e === "final");
    expect(m.records().flatMap((r) => r.ids)).not.toContain("a");
  });
});
