import { describe, expect, test } from "vitest";
import { CONFIG, COVERS, SOLIDS, bodyRadius, type GameState, type Hider } from "../packages/game/src/index.ts";
import type { ServerMessage, SnapshotMessage } from "../packages/protocol/src/index.ts";
import { Hub, type Connection } from "../apps/server/src/hub.ts";

class Client implements Connection {
  raw: string[] = [];
  ip = "1.1.1.1";
  closed = "";
  close(why: string) { this.closed = why; }
  send(text: string) { this.raw.push(text); }
  get all() { return this.raw.map((t) => JSON.parse(t) as ServerMessage); }
  last<T extends ServerMessage["type"]>(type: T) {
    return this.all.filter((m) => m.type === type).at(-1) as Extract<ServerMessage, { type: T }> | undefined;
  }
  #id = "";
  get id() { return (this.#id ||= this.last("joined")!.id); }
}
let clock = 0; // 부를 때마다 1초씩 지나게 해서 호출 제한에 걸리지 않게 한다
const HOLD = 400; // 끊긴 자리를 지키는 20초
const quick = { ...CONFIG, hideSeconds: 0.5, seekSeconds: 2 };
const say = (hub: Hub, c: Client, m: object) => hub.receive(c, JSON.stringify(m));
const ticks = (hub: Hub, n: number) => { for (let i = 0; i < n; i++) hub.tick(); };
/** n명이 한 방에 모인다. 첫 사람이 방장이다. */
function party(n: number, config = quick, seed = 5) {
  const hub = new Hub({ seed, config, now: () => (clock += 1000) }), all = Array.from({ length: n }, () => new Client());
  say(hub, all[0]!, { type: "create", nickname: "P0" });
  const code = all[0]!.last("joined")!.room;
  all.slice(1).forEach((c, i) => say(hub, c, { type: "join", room: code, nickname: `P${i + 1}` }));
  return { hub, all, code, host: all[0]!, room: hub.rooms.get(code)! };
}
function playing(n: number, config = quick, seed = 5) {
  const p = party(n, config, seed);
  say(p.hub, p.host, { type: "start" });
  p.hub.tick();
  const seeker = p.all.find((c) => c.id === p.room.match!.seekerId)!;
  return { ...p, seeker, hiders: p.all.filter((c) => c !== seeker) };
}

describe("방 만들기와 참여", () => {
  test("방 코드는 헷갈리는 글자를 뺀 8자리다", () => {
    for (let i = 0; i < 50; i++) expect(party(1).code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
  test("코드로 들어오면 모두에게 별명과 방장을 알린다", () => {
    const { all, host, code } = party(3);
    for (const c of all) expect(c.last("room")).toMatchObject({ code, phase: "lobby", hostId: host.id });
    expect(host.last("room")!.members.map((m) => m.nickname)).toEqual(["P0", "P1", "P2"]);
    expect(new Set(host.last("room")!.members.map((m) => m.color)).size).toBe(3);
  });
  test("없는 방과 꽉 찬 방에는 들어갈 수 없다", () => {
    const { hub, code } = party(8), x = new Client();
    say(hub, x, { type: "join", room: "ZZZZ9999", nickname: "x" });
    expect(x.last("error")!.code).toBe("room_not_found");
    say(hub, x, { type: "join", room: code, nickname: "x" });
    expect(x.last("error")!.code).toBe("room_full");
    expect(x.last("joined")).toBeUndefined();
  });
  test("다른 방의 소식은 오지 않는다", () => {
    const a = party(2), x = new Client();
    say(a.hub, x, { type: "create", nickname: "다른방" });
    const n = x.all.filter((m) => m.type === "room").length;
    say(a.hub, a.host, { type: "start" });
    ticks(a.hub, 5);
    expect(x.all.filter((m) => m.type === "room").length).toBe(n);
    expect(x.last("snapshot")!.phase).toBe("lobby");
  });
  test("대기실에서도 움직이고 부풀 수 있다", () => {
    const { hub, all } = party(2);
    say(hub, all[1]!, { type: "input", seq: 1, x: -1, y: 0, action: false });
    const x0 = 450;
    ticks(hub, 20);
    const s = all[1]!.last("snapshot")!;
    expect(s.phase).toBe("lobby");
    expect(Math.abs(s.self.x - x0)).toBeGreaterThan(50);
    expect(s.self.size).toBeGreaterThan(0);
    expect(s.visiblePlayers.map((p) => p.id)).toEqual([all[0]!.id]);
  });
  test("모두 나간 방은 2분 뒤 지워지고, 그전에는 다시 들어와 방장이 된다", () => {
    const { hub, host, code } = party(1);
    hub.disconnect(host);
    ticks(hub, HOLD + 2390);
    const back = new Client();
    say(hub, back, { type: "join", room: code, nickname: "나" });
    expect(back.last("room")!.hostId).toBe(back.id);
    hub.disconnect(back);
    ticks(hub, HOLD + 2401);
    expect(hub.rooms.size).toBe(0);
  });
  test("잘못된 메시지는 오류로 답한다", () => {
    const { hub, host } = party(1);
    hub.receive(host, "{{{");
    expect(host.last("error")!.code).toBe("bad_message");
  });
});

describe("시작과 진행", () => {
  test("방장만, 두 명 이상일 때 시작할 수 있다", () => {
    const solo = party(1);
    say(solo.hub, solo.host, { type: "start" });
    expect(solo.host.last("error")!.code).toBe("not_enough");
    expect(solo.room.match).toBeNull();
    const { hub, all, room } = party(3);
    say(hub, all[1]!, { type: "start" });
    expect(room.match).toBeNull();
    say(hub, all[0]!, { type: "start" });
    expect(room.match).not.toBeNull();
  });
  test("두 명이면 컴퓨터 친구가 표시되어 들어온다", () => {
    const { host } = playing(2);
    const m = host.last("room")!;
    expect(m.phase).toBe("playing");
    expect(m.members.filter((x) => x.bot)).toHaveLength(1);
    expect(host.last("round")).toMatchObject({ round: 1, total: 2 });
  });
  test("라운드 결과와 최종 순위를 받고, 방장이 다시 하기를 누르면 바로 새 게임이 시작된다", () => {
    const { hub, all, host, room } = playing(3);
    ticks(hub, 3 * (10 + 40 + 60 + 130));
    for (const c of all) {
      expect(c.all.filter((m) => m.type === "round_result")).toHaveLength(3);
      const f = c.last("final_result")!;
      expect(f.rows.map((r) => r.nickname).sort()).toEqual(["P0", "P1", "P2"]);
      expect(f.rows[0]!.rank).toBe(1);
    }
    expect(host.last("room")!.phase).toBe("final");
    say(hub, all[1]!, { type: "rematch" });
    expect(room.phase).toBe("final");
    say(hub, host, { type: "rematch" });
    expect(room.phase).toBe("playing");
    ticks(hub, 1);
    expect(all[2]!.last("snapshot")).toMatchObject({ tick: 1, phase: "hiding" });
  });
  test("게임 중에 들어온 사람은 정보를 받지 않고 기다렸다가 다음 게임에 참여한다", () => {
    const { hub, code, host, room } = playing(3), late = new Client();
    say(hub, late, { type: "join", room: code, nickname: "늦음" });
    expect(late.last("room")!.members.find((m) => m.id === late.id)!.waiting).toBe(true);
    ticks(hub, 30);
    expect(late.last("snapshot")).toBeUndefined();
    while (room.phase !== "final") hub.tick();
    say(hub, host, { type: "rematch" });
    hub.tick();
    expect(late.last("snapshot")).toBeDefined();
  });
  test("틱 사이에 눌렀다 뗀 버튼도 한 번 눌린 것으로 처리하고, 늦게 온 옛 입력은 버린다", () => {
    const { hub, seeker } = playing(3);
    ticks(hub, 12);
    say(hub, seeker, { type: "input", seq: 1, x: 0, y: 0, action: true });
    say(hub, seeker, { type: "input", seq: 3, x: 0, y: 0, action: false });
    say(hub, seeker, { type: "input", seq: 2, x: 1, y: 0, action: false });
    const x = seeker.last("snapshot")!.self.x;
    hub.tick();
    expect(seeker.last("snapshot")).toMatchObject({ needles: 4, ackSeq: 3 });
    expect(seeker.last("snapshot")!.self.x).toBe(x);
  });
});

describe("끊김과 재접속", () => {
  const rejoin = (hub: Hub, code: string, old: Client, resume = old.last("joined")!.resume) => {
    const c = new Client();
    say(hub, c, { type: "join", room: code, nickname: "아무개", resume });
    return c;
  };
  const long = { ...quick, seekSeconds: 60 };

  test("20초 안에 돌아오면 같은 자리와 이름, 역할로 이어서 한다", () => {
    const { hub, code, seeker, room } = playing(3, { ...long, needles: 0, touchReach: -999 });
    const name = room.match && seeker.last("room")!.members.find((m) => m.id === seeker.id)!.nickname;
    hub.disconnect(seeker);
    ticks(hub, HOLD - 5);
    const back = rejoin(hub, code, seeker);
    expect(back.id).toBe(seeker.id);
    expect(back.last("room")!.members.find((m) => m.id === back.id)).toMatchObject({ nickname: name, away: false, bot: false });
    expect(back.last("round")).toMatchObject({ round: 1, seekerId: back.id });
    hub.tick();
    expect(back.last("snapshot")!.self.role).toBe("seeker");
    say(hub, back, { type: "input", seq: 1, x: 0, y: 0, action: false });
    hub.tick();
    expect(back.last("snapshot")!.ackSeq).toBe(1);
  });
  test("끊긴 동안 다른 사람에게 표시하고 컴퓨터가 대신 움직인다", () => {
    const { hub, hiders, seeker, room } = playing(3, long), gone = hiders[0]!, h = room.match!.game.hiders.find((q) => q.id === gone.id)!;
    const { x, y } = h;
    hub.disconnect(gone);
    expect(seeker.last("room")!.members.find((m) => m.id === gone.id)).toMatchObject({ away: true, bot: false });
    ticks(hub, 8);
    expect(Math.hypot(h.x - x, h.y - y)).toBeGreaterThan(20);
    ticks(hub, HOLD);
    expect(seeker.last("room")!.members.find((m) => m.id === gone.id)).toMatchObject({ away: false, bot: true });
  });
  test("20초가 지나면 자리를 잃고, 새 사람으로 들어간다", () => {
    const { hub, code, hiders } = playing(3, long);
    hub.disconnect(hiders[0]!);
    ticks(hub, HOLD + 1);
    const back = rejoin(hub, code, hiders[0]!);
    expect(back.id).not.toBe(hiders[0]!.id);
    expect(back.last("room")!.members.find((m) => m.id === back.id)!.waiting).toBe(true);
  });
  test("결과 화면과 최종 결과에서 돌아와도 그 화면을 다시 받는다", () => {
    const { hub, code, all, room } = playing(3);
    while (!all[1]!.last("round_result")) hub.tick();
    hub.disconnect(all[1]!);
    const back = rejoin(hub, code, all[1]!);
    expect(back.last("round_result")!.round).toBe(1);
    while (room.phase !== "final") hub.tick();
    hub.disconnect(back);
    expect(rejoin(hub, code, back).last("final_result")!.rows).toHaveLength(3);
  });
  test("재접속 토큰은 본인에게만 보내고, 틀린 토큰으로는 자리를 뺏지 못한다", () => {
    const { hub, code, all } = party(3), token = all[1]!.last("joined")!.resume;
    expect(token).toMatch(/^[\w-]{32}$/);
    expect(new Set(all.map((c) => c.last("joined")!.resume)).size).toBe(3);
    for (const c of [all[0]!, all[2]!]) expect(c.raw.join()).not.toContain(token);
    const thief = rejoin(hub, code, all[1]!, "x".repeat(32));
    expect(thief.id).not.toBe(all[1]!.id);
    expect(all[1]!.closed).toBe("");
  });
  test("옛 연결이 살아 있는 채로 다시 들어오면 옛 연결을 끊고 이어받는다", () => {
    const { hub, code, all } = party(2);
    const back = rejoin(hub, code, all[1]!);
    expect(back.id).toBe(all[1]!.id);
    expect(all[1]!.last("error")!.code).toBe("replaced");
    expect(all[1]!.closed).not.toBe("");
    hub.disconnect(all[1]!); // 뒤늦게 온 옛 연결의 종료가 새 연결을 끊으면 안 된다
    expect(all[0]!.last("room")!.members.every((m) => !m.away)).toBe(true);
    ticks(hub, HOLD + 5);
    expect(all[0]!.last("room")!.members).toHaveLength(2);
  });
  test("방장이 돌아오지 않으면 먼저 들어온 사람이 방장이 되고, 돌아오면 방장을 지킨다", () => {
    const { hub, code, all } = party(3);
    hub.disconnect(all[0]!);
    const back = rejoin(hub, code, all[0]!);
    expect(all[2]!.last("room")!.hostId).toBe(back.id);
    hub.disconnect(back);
    ticks(hub, HOLD + 1);
    expect(all[2]!.last("room")!.hostId).toBe(all[1]!.id);
  });
  test("혼자 남으면 대기실로 돌아가고 이유를 알린다", () => {
    const { hub, all, room } = playing(2, long);
    hub.disconnect(all[1]!);
    ticks(hub, 5);
    expect(room.phase).toBe("playing"); // 20초는 기다린다
    ticks(hub, HOLD);
    expect(room.phase).toBe("lobby");
    expect(all[0]!.last("room")).toMatchObject({ phase: "lobby", notice: "alone" });
    ticks(hub, 1);
    expect(all[0]!.last("snapshot")!.phase).toBe("lobby");
  });
  test("끊긴 사람을 빼고 두 명이 안 되면 시작할 수 없다", () => {
    const { hub, all, host, room } = party(2);
    hub.disconnect(all[1]!);
    say(hub, host, { type: "start" });
    expect(host.last("error")!.code).toBe("not_enough");
    expect(room.match).toBeNull();
  });
});

describe("숨은 위치 보호", () => {
  /** 게임 코드와 따로 만든 판정. 몸 전체를 촘촘히 찍어 하나라도 보일 수 있으면 true. */
  function couldSee(g: GameState, h: Hider): boolean {
    const s = g.seeker, D = Math.hypot(h.x - s.x, h.y - s.y);
    if (h.floating) return D < 521;
    const R = bodyRadius(h.z) + 0.01;
    for (let k = 1; k <= 6; k++) for (let i = 0; i < 180; i++) {
      const a = (i * Math.PI) / 90, x = h.x + (Math.cos(a) * R * k) / 6, y = h.y + (Math.sin(a) * R * k) / 6;
      const d = Math.hypot(x - s.x, y - s.y);
      let off = Math.abs(Math.atan2(y - s.y, x - s.x) - s.angle);
      if (off > Math.PI) off = 2 * Math.PI - off;
      if (d > 330.1 || (off > 0.751 && d > 62.1)) continue;
      if (COVERS.some((c) => c.round ? Math.hypot(x - c.x, y - c.y) < c.w / 2 - 0.02 : Math.abs(x - c.x) < c.w / 2 - 0.02 && Math.abs(y - c.y) < c.h / 2 - 0.02)) continue;
      const n = Math.ceil(d / 2);
      let blocked = false;
      for (let j = 1; j < n && !blocked; j++) {
        const px = s.x + ((x - s.x) * j) / n, py = s.y + ((y - s.y) * j) / n;
        blocked = SOLIDS.some((r) => px > r.x + 2 && px < r.x + r.w - 2 && py > r.y + 2 && py < r.y + r.h - 2);
      }
      if (!blocked) return true;
    }
    return false;
  }

  test("4명 게임에서 술래가 받은 모든 메시지에 볼 수 없는 사람의 위치가 없다 (6판)", () => {
    const count = { snaps: 0, hidden: 0, seen: 0, heard: 0 };
    const allowedTypes = new Set(["joined", "room", "snapshot", "round", "round_result", "final_result"]);
    for (let seed = 1; seed <= 6; seed++) {
      const { hub, seeker, hiders, room } = playing(4, { ...CONFIG, touchReach: -999, needles: 0 }, seed);
      let r = seed * 9973, seq = 0;
      const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
      const start = seeker.raw.length;
      for (let t = 0; t < 1390; t++) {
        const g = room.match!.game;
        for (const [i, c] of hiders.entries()) {
          const me = g.hiders.find((h) => h.id === c.id)!;
          if (t % 15 === 0) say(hub, c, { type: "input", seq: ++seq, x: rnd() < 0.4 ? 0 : rnd() * 2 - 1, y: rnd() < 0.4 ? 0 : rnd() * 2 - 1, action: rnd() < 0.05 || me.z > 0.4 });
          if (t % 60 === 19 * i) { // 술래 근처 가구에 숨는 상황을 자주 만든다
            const { x, y } = g.seeker;
            const k = [...COVERS].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[(rnd() * 4) | 0]!;
            me.x = k.x; me.y = k.y; if (t > 200) me.z = 0.3 + rnd() * 0.6;
          }
        }
        if (t % 15 === 0) say(hub, seeker, { type: "input", seq: ++seq, x: rnd() * 2 - 1, y: rnd() * 2 - 1, action: false });
        const before = seeker.raw.length;
        hub.tick();
        const snap = JSON.parse(seeker.raw[before]!) as SnapshotMessage;
        count.snaps++;
        const shown = new Set(snap.visiblePlayers.map((p) => p.id));
        for (const h of g.hiders) {
          if (shown.has(h.id)) {
            count.seen++;
            if (g.phase === "hiding" || !couldSee(g, h)) expect.fail(`seed ${seed} tick ${g.tick}: ${h.id}가 보이면 안 된다`);
          } else {
            count.hidden++;
            if (JSON.stringify([snap.visiblePlayers, snap.events, snap.self]).includes(`"${h.id}"`)) expect.fail(`${h.id}의 흔적이 있다`);
          }
        }
        const audible = g.noises.filter((n) => Math.hypot(n.x - g.seeker.x, n.y - g.seeker.y) <= n.radius).length;
        if (snap.noises.length !== audible) expect.fail(`들리지 않는 소리를 보냈다: ${snap.noises.length} != ${audible}`);
        if (snap.noises.some((n) => Object.keys(n).sort().join() !== "id,radius,x,y" || g.hiders.some((h) => n.id.includes(h.id)))) expect.fail("소리에 누구인지 드러난다");
        count.heard += audible;
        const fields = Object.keys(snap).filter((k) => k !== "endsAtTick").sort().join();
        if (fields !== "ackSeq,aliveCount,events,needles,noises,phase,pokeIn,self,tick,type,visiblePlayers") expect.fail(`모르는 필드: ${fields}`);
      }
      // 스냅샷 말고 다른 메시지에는 좌표가 없어야 한다.
      for (const m of seeker.all.slice(start)) {
        expect(allowedTypes.has(m.type)).toBe(true);
        if (m.type !== "snapshot" && /"(x|y|size|floating)":/.test(JSON.stringify(m))) expect.fail(JSON.stringify(m));
      }
    }
    expect(count.hidden).toBeGreaterThan(9000);
    expect(count.seen).toBeGreaterThan(300);
    expect(count.heard).toBeGreaterThan(60);
  }, 30_000);
});
