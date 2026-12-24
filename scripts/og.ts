/** 초대 링크 미리보기 이미지를 게임 화면으로 만든다. 그림이 바뀌면 npm run og로 다시 만든다. */
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, root: "apps/web", logLevel: "error", server: { port: 0, fs: { allow: ["."] } } });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const at = `${vite.resolvedUrls!.local[0]}og-maker`;
await page.route("**/og-maker", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!DOCTYPE html>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&display=block">
<style>body{margin:0;overflow:hidden;background:#54183a}canvas{position:absolute;left:-560px;top:-330px;width:2320px;height:1240px}
h1{position:absolute;left:0;right:0;top:36px;margin:0;text-align:center;font:150px/1 Jua;color:#ffd23f;-webkit-text-stroke:26px #35102a;paint-order:stroke fill}
p{position:absolute;left:50%;bottom:34px;transform:translateX(-50%);margin:0;padding:8px 34px;border-radius:24px;font:46px/1.3 Jua;background:#35102a;color:#fff3dc;white-space:nowrap}</style>
<canvas></canvas><h1>빵빵 숨바꼭질</h1><p>참을까, 뀔까? 풍선 숨바꼭질</p>
<script type="module">
import { createRenderer } from "/src/render.ts";
import { Effects } from "/src/effects.ts";
await document.fonts.load("40px Jua", "빵뿌웅숨");
const hider = (id, x, y, size, more = {}) => ({ id, role: "hider", x, y, angle: 0, size, ...more });
const color = { a: "#ff4f6d", b: "#38b6ff", c: "#7ed957" };
createRenderer(document.querySelector("canvas"))({
  self: null, others: [hider("a", 620, 700, 0.95), hider("b", 398, 610, 0.7), { id: "s", role: "seeker", x: 745, y: 590, angle: 2.5 }],
  focus: hider("f", 560, 610, 0), who: (id) => ({ nickname: "", color: color[id] ?? "#fff" }),
  rings: [{ x: 398, y: 610, radius: 300, born: 1000, size: 0.9 }], effects: new Effects(true), pokedAt: -1e9, inset: { top: 0, bottom: 0 },
}, 1180);
document.title = "ready";
</script>` }));
page.on("pageerror", (e) => console.error(e));
await page.goto(at);
await page.waitForFunction(() => document.title === "ready");
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "apps/web/public/og.png" });
await browser.close();
await vite.close();
