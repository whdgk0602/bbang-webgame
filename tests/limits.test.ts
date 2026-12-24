import { expect, test } from "vitest";
import { Hub, type Connection } from "../apps/server/src/hub.ts";

function setup() {
  let now = 0;
  const hub = new Hub({ seed: 1, now: () => now });
  const client = (ip = "1.1.1.1") => {
    const c = { ip, raw: [] as string[], closed: "", send(t: string) { this.raw.push(t); }, close(why: string) { this.closed = why; } };
    return c satisfies Connection;
  };
  return { hub, client, pass: (ms: number) => { now += ms; } };
}
const input = (seq: number) => JSON.stringify({ type: "input", seq, x: 0, y: 0, action: false });

test("정상 속도(초당 20번)로는 오래 보내도 끊지 않는다", () => {
  const { hub, client, pass } = setup(), c = client();
  hub.connect(c);
  hub.receive(c, JSON.stringify({ type: "create", nickname: "a" }));
  for (let i = 0; i < 5000; i++) { pass(50); hub.receive(c, input(i)); }
  expect(c.closed).toBe("");
});
test("네트워크가 막혔다 풀려 한꺼번에 도착한 3초치는 받아 준다", () => {
  const { hub, client } = setup(), c = client();
  hub.connect(c);
  for (let i = 0; i < 60; i++) hub.receive(c, input(i));
  expect(c.closed).toBe("");
});
test("메시지를 쏟아부으면 끊는다", () => {
  const { hub, client, pass } = setup(), c = client();
  hub.connect(c);
  for (let i = 0; i < 1000 && !c.closed; i++) { pass(2); hub.receive(c, input(i)); }
  expect(c.closed).not.toBe("");
});
test("한 주소에서 방을 1분에 10개까지만 만든다", () => {
  const { hub, client, pass } = setup();
  const make = (ip: string) => { const c = client(ip); hub.connect(c); hub.receive(c, JSON.stringify({ type: "create", nickname: "a" })); hub.disconnect(c); return JSON.parse(c.raw[0]!); };
  for (let i = 0; i < 10; i++) expect(make("1.1.1.1").type).toBe("joined");
  expect(make("1.1.1.1")).toMatchObject({ type: "error", code: "busy" });
  expect(make("2.2.2.2").type).toBe("joined");
  pass(60_000);
  expect(make("1.1.1.1").type).toBe("joined");
});
test("한 주소에서 30개까지만 접속할 수 있고, 끊으면 다시 자리가 난다", () => {
  const { hub, client } = setup(), all = Array.from({ length: 30 }, () => client());
  for (const c of all) expect(hub.connect(c)).toBe(true);
  expect(hub.connect(client())).toBe(false);
  expect(hub.connect(client("2.2.2.2"))).toBe(true);
  hub.disconnect(all[0]!);
  expect(hub.connect(client())).toBe(true);
});
test("10분 동안 아무 조작이 없으면 연결을 쉬게 한다. 조작하면 다시 센다", () => {
  const { hub, client, pass } = setup(), idle = client(), busy = client();
  for (const c of [idle, busy]) { hub.connect(c); hub.receive(c, JSON.stringify({ type: "create", nickname: "a" })); }
  pass(9 * 60_000); hub.receive(busy, input(1)); hub.tick();
  expect([idle.closed, busy.closed]).toEqual(["", ""]);
  pass(61_000); hub.tick();
  expect(idle.closed).not.toBe("");
  expect(JSON.parse(idle.raw.at(-1)!)).toMatchObject({ type: "error", code: "idle" });
  expect(busy.closed).toBe("");
});
