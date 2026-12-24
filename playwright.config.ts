import { defineConfig } from "@playwright/test";
// 설치된 Chrome을 쓴다. 브라우저를 따로 내려받지 않는다.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  fullyParallel: true,
  workers: 2,
  use: { channel: "chrome", headless: true },
});
