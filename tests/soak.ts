/**
 * 8명이 10분 동안 한 방에서 계속 플레이하는 양을 10배속으로 돌린다. (npm run soak, 약 1분)
 * 오류, 메모리 증가, 한 틱 계산 시간, 보내는 양을 잰다. 나갔다 들어오는 사람과 다시 하기도 섞는다.
 */
import { WebSocket } from "ws";
import { startServer } from "../apps/server/src/server.ts";

const SPEED = 10, MINUTES = 10, PLAYERS = 8;
const server = await startServer({ port: 0, tickMs: 50 / SPEED, seed: 1, staticDir: "apps/web" });
const errors: string[] = [];
process.on("uncaughtException", (e) => errors.push(String(e)));
process.on("unhandledRejection", (e) => errors.push(String(e)));

let code = "", bytes = 0, wire = 0, snapshots = 0, games = 0, rejoined = 0, finishing = false;
function player(i: number) {
  let resume: string | undefined, seq = 0, ws: WebSocket, me = "", host = "", timer: NodeJS.Timeout;
  const send = (m: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  const open = () => {
    ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    ws.on("open", () => send(code ? { type: "join", room: code, nickname: `P${i}`, resume } : { type: "create", nickname: `P${i}` }));
    ws.on("error", (e) => errors.push(String(e)));
    ws.on("message", (d) => {
      const text = String(d), m = JSON.parse(text);
      if (m.type === "joined") { if (resume === m.resume) rejoined++; code = m.room; me = m.id; resume = m.resume; seq = 0; }
      if (m.type === "snapshot") { bytes += text.length; snapshots++; }
      if (m.type === "error") errors.push(m.message);
      if (m.type === "room") {
        host = m.hostId;
        if (host === me && m.phase === "lobby" && m.members.length === PLAYERS) send({ type: "start" });
        if (host === me && m.phase === "final") { games++; setTimeout(() => send({ type: "rematch" }), 20); }
      }
    });
    ws.on("close", () => { wire += (ws as unknown as { _socket?: { bytesRead: number } })._socket?.bytesRead ?? 0; if (!finishing) setTimeout(open, 100); });
  };
  open();
  let x = 0, y = 0;
  // 배속이라도 초당 메시지 수 제한은 실제 시간 기준이므로 실제 속도(초당 20번)로 보낸다.
  timer = setInterval(() => {
    if (Math.random() < 0.1) { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; }
    send({ type: "input", seq: ++seq, x, y, action: Math.random() < 0.2 });
    if (i > 0 && Math.random() < 0.002) ws.terminate();
  }, 50);
  return () => { clearInterval(timer); ws.terminate(); };
}
const stops = [player(0)];
while (!code) await new Promise((r) => setTimeout(r, 5));
for (let i = 1; i < PLAYERS; i++) stops.push(player(i));

const heap = () => { globalThis.gc!(); return process.memoryUsage().heapUsed / 1e6; };
const total = (MINUTES * 60_000) / SPEED, samples: number[] = [];
const cpu = process.cpuUsage(), t0 = performance.now();
for (let k = 1; k <= 10; k++) { await new Promise((r) => setTimeout(r, total / 10)); samples.push(heap()); }
const used = process.cpuUsage(cpu), wall = performance.now() - t0;
finishing = true;
for (const s of stops) s();
await new Promise((r) => setTimeout(r, 300));
await server.close();

const early = (samples[1]! + samples[2]!) / 2, late = (samples[8]! + samples[9]!) / 2;
console.log(`게임 ${games}판, 재접속 ${rejoined}번, 스냅샷 ${snapshots}개 (평균 ${Math.round(bytes / snapshots)}바이트, 한 명당 초당 ${((bytes / snapshots) * 20 / 1000).toFixed(1)}KB)`);
console.log(`실제 전송량: 8명 ${MINUTES}분에 ${(wire / 1e6).toFixed(1)}MB (압축 전 스냅샷 ${(bytes / 1e6).toFixed(1)}MB), 서버 전체 메모리 ${(process.memoryUsage().rss / 1e6).toFixed(0)}MB`);
console.log(`메모리 MB: ${samples.map((s) => s.toFixed(1)).join(" ")}`);
console.log(`CPU: 실제 속도로 환산해 코어의 ${(((used.user + used.system) / 1000 / wall) * 100 / SPEED).toFixed(1)}% (시험용 접속 8개 포함)`);
console.log(`오류 ${errors.length}개`, errors.slice(0, 5));
const ok = !errors.length && late - early < 3 && games > 0 && rejoined > 0 && snapshots > 60_000;
console.log(ok ? "통과" : "실패");
process.exit(ok ? 0 : 1);
