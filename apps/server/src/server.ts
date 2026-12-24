import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve, sep } from "node:path";
import { WebSocketServer } from "ws";
import type { GameConfig } from "../../../packages/game/src/index.ts";
import { MAX_MESSAGE_BYTES } from "../../../packages/protocol/src/index.ts";
import { Hub, sendTo, type Connection } from "./hub.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png",
};

async function loadFile(root: string, url: string) {
  try {
    const path = decodeURIComponent(new URL(url, "http://x").pathname);
    const file = resolve(root, `.${path === "/" ? "/index.html" : path}`);
    const type = TYPES[extname(file)];
    if (!file.startsWith(root + sep) || !type) return null;
    return { type, body: await readFile(file) };
  } catch {
    return null;
  }
}

export async function startServer(o: { port: number; tickMs: number; seed: number; staticDir: string; config?: GameConfig; lanOrigin?: string;
  /** 인터넷에 공개한 주소. 없으면 접속한 주소를 쓴다. */
  publicUrl?: string;
  /** 프록시 뒤에 있을 때 접속한 사람의 주소가 담긴 머리글. 프록시가 직접 써 주는 것만 적는다. */
  clientIpHeader?: string;
  /** 게임이 끝날 때마다 익명 집계 한 줄을 받는다. */
  log?: (line: string) => void;
}) {
  const root = resolve(o.staticDir);
  const http = createServer(async (req, res) => {
    const url = req.url ?? "/";
    if (url === "/stats") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      return void res.end(JSON.stringify(stats()));
    }
    if (url === "/whoami") {
      // 요청한 본인의 주소 정보만 돌려준다.
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => /ip$|^x-forwarded|^forwarded$/.test(k)));
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      return void res.end(JSON.stringify({ ip: ipOf(req), setting: o.clientIpHeader ?? null, headers }));
    }
    const file = await loadFile(root, url);
    res.writeHead(file ? 200 : 404, {
      "content-type": file?.type ?? "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
      // assets 안의 파일은 내용이 바뀌면 이름도 바뀐다.
      "cache-control": file && url.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(file?.type.startsWith("text/html") ? String(file.body).replaceAll("%ORIGIN%", originOf(req)) : file?.body ?? "없는 주소예요.");
  });
  /** 미리보기 이미지는 전체 주소로 적어야 메신저가 읽는다. */
  const originOf = (req: IncomingMessage) => {
    const host = req.headers.host ?? "";
    return o.publicUrl?.replace(/\/$/, "") ?? (/^[\w.:-]+$/.test(host) ? `http://${host}` : "");
  };
  const ipOf = (req: IncomingMessage) => {
    const given = o.clientIpHeader && req.headers[o.clientIpHeader];
    return (typeof given === "string" && given.split(",")[0]!.trim()) || req.socket.remoteAddress || "";
  };
  const hub = new Hub(o), since = new Date().toISOString();
  const stats = () => {
    const { rooms, games, rematches } = hub.counts;
    return { since, rooms, games, rematches, rematchRate: games ? Math.round((rematches / games) * 100) / 100 : null };
  };
  let logged = 0;
  await new Promise<void>((ok, fail) => { http.once("error", fail); http.listen(o.port, "0.0.0.0", ok); });

  const wss = new WebSocketServer({ server: http, path: "/ws", maxPayload: MAX_MESSAGE_BYTES,
    // 스냅샷은 앞의 것과 거의 같아서 압축이 잘 된다. 기억할 창을 줄여 접속마다 쓰는 메모리를 아낀다.
    perMessageDeflate: { serverMaxWindowBits: 12, clientNoContextTakeover: true, zlibDeflateOptions: { level: 3, memLevel: 5 }, threshold: 0 },
  });
  const alive = new WeakSet<object>();
  wss.on("connection", (ws, req) => {
    const connection: Connection = {
      ip: ipOf(req),
      send: (text) => { if (ws.readyState === ws.OPEN) ws.send(text); },
      close: (reason) => ws.close(1008, reason),
    };
    ws.on("error", () => {}); // ws가 이유 코드와 함께 스스로 닫는다. 처리기가 없으면 서버가 죽는다.
    if (!hub.connect(connection)) {
      sendTo(connection, { type: "error", code: "busy", message: "같은 와이파이에서 너무 많이 접속했어요. 안 쓰는 창을 닫고 다시 들어오세요." });
      return connection.close("too many connections");
    }
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("message", (data) => hub.receive(connection, String(data)));
    ws.on("close", () => hub.disconnect(connection));
  });

  // 휴대폰이 와이파이에서 조용히 사라져도 자리를 비운다.
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) { ws.terminate(); continue; }
      alive.delete(ws);
      ws.ping();
    }
  }, 5000);

  // setInterval은 조금씩 밀리므로 실제 시간에 맞춰 밀린 틱을 처리한다.
  let next = performance.now() + o.tickMs;
  const timer = setInterval(() => {
    const now = performance.now();
    if (now - next > o.tickMs * 20) next = now; // 오래 멈췄다면 따라잡지 않는다.
    while (next <= now) { hub.tick(); next += o.tickMs; }
    if (hub.counts.games !== logged) { logged = hub.counts.games; o.log?.(`집계 ${JSON.stringify(stats())}`); }
  }, Math.min(10, o.tickMs));

  return {
    port: (http.address() as AddressInfo).port,
    close: async () => {
      clearInterval(timer);
      clearInterval(ping);
      for (const ws of wss.clients) ws.terminate();
      http.closeAllConnections();
      await new Promise((r) => http.close(r));
    },
  };
}
