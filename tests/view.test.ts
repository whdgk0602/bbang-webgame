import { describe, expect, test } from "vitest";
import { CONFIG, COVERS, createGame, stepGame, viewFor } from "../packages/game/src/index.ts";

function scene(h: object, s: object) {
  const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
  while (g.phase === "hiding") stepGame(g, {});
  Object.assign(g.hiders[0]!, h);
  Object.assign(g.seeker, s);
  g.noises = [];
  return g;
}
const sees = (h: object, s: object) => viewFor(scene(h, s), "s").visiblePlayers.length === 1;
const TABLE = COVERS.find((c) => c.kind === "table")!;
const CURTAIN = COVERS.find((c) => c.kind === "curtain")!;

describe("술래의 시야", () => {
  // 가로로 트인 y=380 복도를 쓴다
  test("앞쪽 330 안이면 보이고 그보다 멀면 보이지 않는다", () => {
    expect(sees({ x: 500, y: 390 }, { x: 200, y: 390, angle: 0 })).toBe(true);
    expect(sees({ x: 560, y: 390 }, { x: 200, y: 390, angle: 0 })).toBe(false);
  });
  test("시야각 밖은 보이지 않는다", () => {
    expect(sees({ x: 300, y: 390 }, { x: 200, y: 390, angle: 0.7 })).toBe(true);
    expect(sees({ x: 300, y: 390 }, { x: 200, y: 390, angle: 1.2 })).toBe(false);
  });
  test("62 안이면 뒤에 있어도 보인다", () => {
    expect(sees({ x: 260, y: 390 }, { x: 200, y: 390, angle: Math.PI })).toBe(true);
    expect(sees({ x: 290, y: 390 }, { x: 200, y: 390, angle: Math.PI })).toBe(false);
  });
  test("벽 너머는 보이지 않는다", () => {
    expect(sees({ x: 480, y: 260 }, { x: 360, y: 260, angle: 0 })).toBe(false);
  });
  test("가구 밑에 다 들어가면 안 보이고 삐져나오면 보인다", () => {
    const s = { x: TABLE.x, y: TABLE.y + 120, angle: -Math.PI / 2 };
    expect(sees({ x: TABLE.x, y: TABLE.y, z: 0.5 }, s)).toBe(false);
    expect(sees({ x: TABLE.x, y: TABLE.y + 25, z: 0.5 }, s)).toBe(true);
    const c = { x: 200, y: CURTAIN.y, angle: Math.PI };
    expect(sees({ x: CURTAIN.x, y: CURTAIN.y, z: 0.5 }, c)).toBe(false);
    expect(sees({ x: CURTAIN.x, y: CURTAIN.y, z: 0.7 }, c)).toBe(true);
  });
  test("떠오른 사람은 520 안이면 벽 너머에서도, 뒤에서도 보인다", () => {
    const h = { x: 480, y: 260, z: 1, floating: true };
    expect(sees(h, { x: 360, y: 260, angle: Math.PI })).toBe(true);
    expect(sees({ ...h, x: 700, y: 560 }, { x: 60, y: 200, angle: 0 })).toBe(false);
  });
});

describe("술래에게 보내는 정보", () => {
  const far = { x: 700, y: 560, z: 0.3 };
  test("숨기 단계에는 바로 옆에 있어도 위치를 넣지 않는다", () => {
    const g = createGame({ seed: 1, seekerId: "s", hiderIds: ["h"] });
    Object.assign(g.hiders[0]!, { x: g.seeker.x + 30, y: g.seeker.y });
    expect(viewFor(g, "s").visiblePlayers).toEqual([]);
  });
  test("소리는 반경 안에서만 전달되고 플레이어 id가 없다", () => {
    const g = scene(far, { x: 600, y: 560, angle: Math.PI });
    g.noises = [{ playerId: "h", x: 700, y: 560, radius: 120 }];
    const v = viewFor(g, "s");
    expect(v.visiblePlayers).toEqual([]);
    expect(v.noises).toHaveLength(1);
    expect(v.noises[0]).toMatchObject({ x: 700, y: 560, radius: 120 });
    expect(JSON.stringify(v.noises)).not.toContain('"h"');
    g.noises[0]!.radius = 90;
    expect(viewFor(g, "s").noises).toEqual([]);
  });
  test("보이지 않는 사람의 크기나 상태도 새지 않는다: 숨은 상태만 다르면 메시지가 같다", () => {
    const s = { x: 60, y: 200, angle: 0 };
    const a = viewFor(scene(far, s), "s");
    const b = viewFor(scene({ x: TABLE.x, y: TABLE.y, z: 0.8 }, s), "s");
    expect(a).toEqual(b);
  });
  test("생존자 수, 바늘 수, 남은 시간은 넣는다", () => {
    const v = viewFor(scene(far, {}), "s");
    expect(v).toMatchObject({ aliveCount: 1, needles: CONFIG.needles, phase: "seeking" });
    expect(v.endsAtTick! - v.tick).toBe(1200);
  });
});

test("숨는 사람은 멀리 있는 술래와 모든 소리를 본다", () => {
  const g = scene({ x: 700, y: 760 }, { x: 60, y: 200, angle: 0 });
  g.noises = [{ playerId: "h", x: 700, y: 760, radius: 60 }];
  const v = viewFor(g, "h");
  expect(v.visiblePlayers.map((p) => p.role)).toEqual(["seeker"]);
  expect(v.noises).toHaveLength(1);
  expect(v.self).toMatchObject({ role: "hider", x: 700, y: 760 });
});
