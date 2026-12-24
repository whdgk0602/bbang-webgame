import { describe, expect, test } from "vitest";
import {
  CONFIG, COVERS, DT, Match, addHider, createGame, createPractice, isInsideCover, removeHider, scoreRound, stepGame, viewFor,
  type Input, type MatchEvent,
} from "../packages/game/src/index.ts";

const act: Input = { x: 0, y: 0, action: true };
function seeking(ids: string[], config = CONFIG) {
  const g = createGame({ seed: 1, seekerId: "s", hiderIds: ids, config });
  while (g.phase === "hiding") stepGame(g, {});
  g.hiders.forEach((h, i) => Object.assign(h, { x: COVERS[i]!.x, y: COVERS[i]!.y }));
  return g;
}
const run = (g: ReturnType<typeof createGame>, s: number, i = {}) => { for (let k = 0; k < Math.round(s / DT); k++) stepGame(g, i); };

describe("점수", () => {
  test("숨는 사람은 1초에 1점, 60초를 버티면 10점을 더 받는다", () => {
    const g = seeking(["a"]);
    run(g, 60, { a: act }); // 계속 작게 유지하므로 참기 점수는 없다
    expect(scoreRound(g)).toEqual({ s: 0, a: 70 });
  });
  test("떠오르지 않고 크기 0.7 이상으로 버틴 1초마다 1점을 더 받는다", () => {
    const g = seeking(["a"]);
    g.hiders[0]!.z = 0.7;
    run(g, 3); // 0.7 → 0.955
    expect(scoreRound(g).a).toBe(6);
    run(g, 2); // 곧 떠오른다. 떠 있는 동안은 1초에 1점뿐이다
    expect(g.hiders[0]!.floating).toBe(true);
    expect(scoreRound(g).a).toBe(5 + 3);
  });
  test("술래는 한 명 잡을 때마다 60 ÷ 숨는 사람 수를 반올림해 받는다", () => {
    const g = seeking(["a", "b", "c", "d", "e", "f", "g"]);
    g.hiders[0]!.status = "ghost";
    g.hiders[1]!.status = "flying";
    expect(scoreRound(g).s).toBe(18); // 60/7 = 8.57 → 9점씩
  });
  test("잡힌 사람은 버틴 시간만큼만 받는다", () => {
    const g = seeking(["a", "b"]);
    run(g, 5);
    g.hiders[0]!.status = "ghost";
    run(g, 55);
    expect(scoreRound(g).a).toBe(5);
    expect(scoreRound(g).b).toBeGreaterThanOrEqual(70);
  });
});

describe("대기실 놀이터", () => {
  test("들어온 사람이 돌아다니고 부풀 수 있고, 술래와 시간 제한이 없다", () => {
    const g = createPractice(1);
    addHider(g, "a"); addHider(g, "b");
    run(g, 5, { b: { x: 1, y: 0, action: false } });
    const v = viewFor(g, "a");
    expect(v.phase).toBe("lobby");
    expect(v.endsAtTick).toBeUndefined();
    expect(v.self.size).toBeGreaterThan(0.4);
    expect(v.visiblePlayers.map((p) => p.id)).toEqual(["b"]);
    run(g, 200);
    expect(g.phase).toBe("lobby");
    removeHider(g, "b");
    expect(viewFor(g, "a").visiblePlayers).toEqual([]);
  });
});

const quick = { ...CONFIG, hideSeconds: 0.5, seekSeconds: 1 };
function playAll(m: Match) {
  const seen: MatchEvent[] = [], seekers: string[] = [m.seekerId];
  for (let i = 0; i < 20_000; i++) {
    const e = m.step({});
    if (e) seen.push(e);
    if (e === "round_start") seekers.push(m.seekerId);
    if (e === "final") return { seen, seekers };
  }
  throw new Error("끝나지 않음");
}

describe("한 게임", () => {
  test("모두가 술래를 한 번씩 한다", () => {
    const m = new Match({ seed: 3, humans: ["a", "b", "c", "d"], config: quick });
    expect(m.totalRounds).toBe(4);
    const { seen, seekers } = playAll(m);
    expect([...seekers].sort()).toEqual(["a", "b", "c", "d"]);
    expect(seen.filter((e) => e === "round_over")).toHaveLength(4);
  });
  test("6명을 넘으면 6라운드만 하고 술래가 겹치지 않는다", () => {
    const m = new Match({ seed: 3, humans: ["a", "b", "c", "d", "e", "f", "g", "h"], config: quick });
    const { seekers } = playAll(m);
    expect(seekers).toHaveLength(6);
    expect(new Set(seekers).size).toBe(6);
  });
  test("술래 순서는 시드에 따라 섞인다", () => {
    const first = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => new Match({ seed, humans: ["a", "b", "c", "d"], config: quick }).seekerId);
    expect(new Set(first).size).toBeGreaterThan(1);
  });
  test("두 명이면 컴퓨터 친구 하나를 채우고, 컴퓨터는 술래도 순위도 맡지 않는다", () => {
    const m = new Match({ seed: 1, humans: ["a", "b"], config: quick });
    expect(m.players.map((p) => p.bot)).toEqual([false, false, true]);
    const { seekers } = playAll(m);
    expect([...seekers].sort()).toEqual(["a", "b"]);
    expect(m.ranking().map((r) => r.id).sort()).toEqual(["a", "b"]);
    expect(new Match({ seed: 1, humans: ["a", "b", "c"], config: quick }).players).toHaveLength(3);
  });
  test("라운드 점수가 누적되고 동점은 같은 순위다", () => {
    const m = new Match({ seed: 1, humans: ["a", "b", "c"], config: { ...quick, touchReach: -999 } });
    playAll(m);
    // 술래 1번(0점) + 숨기 2번(1초 1점 + 생존 10점)
    expect(m.ranking().map((r) => [r.total, r.rank])).toEqual([[22, 1], [22, 1], [22, 1]]);
  });
  test("숨는 사람이 나가면 컴퓨터가 이어받고 술래 차례에서 빠진다", () => {
    const m = new Match({ seed: 2, humans: ["a", "b", "c", "d"], config: quick });
    const gone = ["a", "b", "c", "d"].find((id) => id !== m.seekerId)!;
    m.replaceWithBot(gone);
    expect(m.game.hiders.some((h) => h.id === gone)).toBe(true);
    const { seekers } = playAll(m);
    expect(seekers).toHaveLength(3);
    expect(seekers).not.toContain(gone);
    expect(m.ranking().map((r) => r.id)).not.toContain(gone);
  });
  test("술래가 나가면 컴퓨터가 남은 라운드를 이어받는다", () => {
    const m = new Match({ seed: 2, humans: ["a", "b", "c"], config: quick }), gone = m.seekerId;
    for (let i = 0; i < 12; i++) m.step({});
    m.replaceWithBot(gone);
    const { x, y } = m.game.seeker;
    for (let i = 0; i < 10; i++) m.step({});
    expect(Math.hypot(m.game.seeker.x - x, m.game.seeker.y - y)).toBeGreaterThan(20);
    const { seekers } = playAll(m);
    expect(seekers).toHaveLength(3); // 나간 술래(현재) + 남은 두 명
    expect(m.ranking().map((r) => r.id)).not.toContain(gone);
  });
  test("잠시 끊긴 사람은 컴퓨터가 대신 움직이고, 돌아오면 순위와 술래 차례를 그대로 지킨다", () => {
    const m = new Match({ seed: 2, humans: ["a", "b", "c"], config: quick });
    const away = ["a", "b", "c"].find((id) => id !== m.seekerId)!, h = () => m.game.hiders.find((q) => q.id === away)!;
    m.setAway(away, true);
    const x = h().x, y = h().y;
    for (let i = 0; i < 9; i++) m.step({ [away]: { x: 0, y: 0, action: false } });
    expect(Math.hypot(h().x - x, h().y - y)).toBeGreaterThan(20);
    m.setAway(away, false);
    const back = { x: h().x, y: h().y };
    m.step({});
    expect({ x: h().x, y: h().y }).toEqual(back);
    const { seekers } = playAll(m);
    expect(seekers).toContain(away);
    expect(m.ranking()).toHaveLength(3);
  });
  test("가구 밑에 숨어 있다가 끊기면 컴퓨터가 밖으로 뛰쳐나가지 않는다", () => {
    const m = new Match({ seed: 2, humans: ["a", "b", "c"] });
    const away = ["a", "b", "c"].find((id) => id !== m.seekerId)!, h = m.game.hiders.find((q) => q.id === away)!;
    Object.assign(h, { x: COVERS[4]!.x + 10, y: COVERS[4]!.y });
    m.setAway(away, true);
    for (let i = 0; i < 150; i++) { m.step({}); expect(isInsideCover(h.x, h.y, COVERS[4]!)).toBe(true); }
  });
});

describe("컴퓨터 술래", () => {
  test("집 안을 돌며 가끔 잡지만 다 잡지는 못하고, 바늘을 한꺼번에 쓰지 않는다", () => {
    let caught = 0, total = 0, far = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const m = new Match({ seed, humans: ["a", "b", "c", "d"] }), visited = new Set<string>();
      for (const p of ["a", "b", "c", "d"]) m.setAway(p, true);
      let needles = 5, usedAt = -100;
      for (let i = 0; i < 1395 && m.game.phase !== "round_result"; i++) {
        m.step({});
        const s = m.game.seeker;
        visited.add(`${Math.floor(s.x / 300)},${Math.floor(s.y / 300)}`);
        if (s.needles < needles) { expect(i - usedAt).toBeGreaterThanOrEqual(24); usedAt = i; needles = s.needles; }
      }
      caught += m.game.hiders.filter((h) => h.status !== "alive").length;
      total += m.game.hiders.length;
      if (visited.size >= 5) far++;
    }
    console.log(`컴퓨터 술래가 잡은 비율 ${caught}/${total}`);
    expect(caught / total).toBeGreaterThan(0.15);
    expect(caught / total).toBeLessThan(0.9);
    expect(far).toBeGreaterThan(6);
  });
});

describe("컴퓨터 친구", () => {
  test("숨기 10초 안에 숨을 곳 밑으로 들어간다", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const m = new Match({ seed, humans: ["a", "b"] });
      for (let i = 0; i < 199; i++) m.step({});
      const bot = m.game.hiders.find((h) => h.id === m.players[2]!.id)!;
      expect(COVERS.some((c) => isInsideCover(bot.x, bot.y, c)), `seed ${seed}: ${bot.x},${bot.y}`).toBe(true);
    }
  });
  test("찾기 60초 동안 바람을 빼고, 자리도 옮기고, 벽에 끼지 않는다", () => {
    let vents = 0, moved = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const m = new Match({ seed, humans: ["a", "b"], config: { ...CONFIG, touchReach: -999 } });
      const bot = () => m.game.hiders.find((h) => h.id === m.players[2]!.id)!, spots = new Set<number>();
      let outside = 0;
      for (let i = 0; i < 1395; i++) {
        m.step({});
        const at = COVERS.findIndex((c) => isInsideCover(bot().x, bot().y, c));
        if (at >= 0) { spots.add(at); outside = 0; } else outside++;
        expect(outside, `seed ${seed}에서 길을 헤맴`).toBeLessThan(260);
      }
      vents += bot().vents;
      moved += spots.size > 1 ? 1 : 0;
    }
    expect(vents).toBeGreaterThan(20);
    expect(moved).toBeGreaterThan(5);
  });
});
