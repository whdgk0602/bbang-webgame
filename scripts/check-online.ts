/** 공개한 주소를 점검한다. 사용법: npm run check -- https://주소 */
import { WebSocket } from "ws";

const origin = new URL(process.argv[2] ?? "http://localhost:3000").origin, results: boolean[] = [];
const check = (name: string, ok: boolean, detail = "") => { results.push(ok); console.log(`${ok ? "통과" : "실패"}  ${name}${detail && `  (${detail})`}`); };

const t0 = performance.now(), html = await (await fetch(origin)).text();
check("첫 화면", html.includes("빵빵 숨바꼭질"), `${Math.round(performance.now() - t0)}ms`);
const image = /og:image" content="([^"]+)"/.exec(html)?.[1] ?? "", og = image ? await fetch(image).catch(() => null) : null;
check("미리보기 이미지", image.startsWith(origin) && og?.headers.get("content-type") === "image/png", image);

async function player(first: object) {
  const ws = new WebSocket(`${origin.replace(/^http/, "ws")}/ws`), got: any[] = [], at: number[] = [];
  ws.on("message", (d) => { const m = JSON.parse(String(d)); got.push(m); if (m.type === "snapshot") at.push(performance.now()); });
  await new Promise((ok, fail) => { ws.once("open", ok); ws.once("error", fail); });
  ws.send(JSON.stringify(first));
  const until = async (f: (m: any) => boolean) => {
    const end = performance.now() + 10_000;
    for (;;) { const m = got.find(f); if (m) return m; if (performance.now() > end) throw new Error("응답 없음"); await new Promise((r) => setTimeout(r, 2)); }
  };
  return { ws, at, until };
}
const a = await player({ type: "create", nickname: "점검1" }), joined = await a.until((m) => m.type === "joined");
const b = await player({ type: "join", room: joined.room, nickname: "점검2" });
check("방 만들고 함께 들어가기", !!(await a.until((m) => m.type === "room" && m.members.length === 2)));
check("내부 주소를 내보내지 않음", !joined.lanOrigin || origin.includes("localhost"));

const rtt: number[] = [];
for (let i = 0; i < 20; i++) { const s = performance.now(); a.ws.ping(); await new Promise((r) => a.ws.once("pong", r)); rtt.push(performance.now() - s); await new Promise((r) => setTimeout(r, 50)); }
rtt.sort((x, y) => x - y);
check("왕복 지연 150ms 이하", rtt[10]! <= 150, `보통 ${rtt[10]!.toFixed(0)}ms, 가장 느릴 때 ${rtt[19]!.toFixed(0)}ms`);
await new Promise((r) => setTimeout(r, 5000));
const gaps = b.at.slice(1).map((t, i) => t - b.at[i]!), rate = 1000 / (gaps.reduce((x, y) => x + y, 0) / gaps.length);
check("초당 20번 진행", rate > 18, `초당 ${rate.toFixed(1)}번, 가장 긴 끊김 ${Math.max(...gaps).toFixed(0)}ms`);
const stats: any = await (await fetch(`${origin}/stats`)).json();
check("익명 집계", stats.rooms >= 1, JSON.stringify(stats));
a.ws.close();
b.ws.close();
process.exit(results.every(Boolean) ? 0 : 1);
