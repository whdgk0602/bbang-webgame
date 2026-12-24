import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { TICK_RATE } from "../../../packages/game/src/index.ts";
import { startServer } from "./server.ts";

/** 인터넷에 배포했을 때의 주소. Render는 RENDER_EXTERNAL_URL을 스스로 넣어 준다. */
const publicUrl = process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL;
const wanted = Number(process.env.PORT ?? 3000);
const virtual = /vmware|virtual|vethernet|wsl|docker|vpn/i;
const lan = publicUrl ? [] : Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? [])
  .filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.") && !virtual.test(name))
  .map((a) => ({ name, origin: `http://${a.address}:${wanted}` })));

const server = await startServer({
  port: wanted, tickMs: 1000 / TICK_RATE, seed: Date.now() >>> 0,
  staticDir: fileURLToPath(new URL("../../web/dist", import.meta.url)),
  ...(publicUrl ? { publicUrl } : {}),
  ...(process.env.CLIENT_IP_HEADER ? { clientIpHeader: process.env.CLIENT_IP_HEADER.toLowerCase() } : {}),
  log: console.log,
  ...(lan[0] ? { lanOrigin: lan[0].origin } : {}),
}).catch((e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `${wanted}번 포트를 이미 쓰고 있어요. PORT 환경 변수로 다른 번호를 정하세요.` : e);
  process.exit(1);
});

if (publicUrl) console.log(`공개 주소: ${publicUrl}`);
else {
  console.log(`\n이 컴퓨터:  http://localhost:${wanted}`);
  for (const { name, origin } of lan) console.log(`휴대폰:     ${origin}   (${name})`);
  console.log("\n방을 만들고 초대 링크를 보내세요. 휴대폰은 같은 와이파이에 연결해야 합니다. 끝내려면 Ctrl+C\n");
}

// 새 버전을 올릴 때 접속을 바로 끊어, 화면이 다시 연결하며 방이 없어졌음을 알리게 한다.
process.once("SIGTERM", () => { void server.close().then(() => process.exit(0)); });
