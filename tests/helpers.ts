import { connect, createServer, type AddressInfo, type Socket } from "node:net";

/** 양방향으로 편도 지연과 흔들림을 넣는 중계기. 순서는 지킨다. cut()은 모든 연결을 갑자기 끊는다. */
export async function slowProxy(target: number, delay: number, jitter: number) {
  const open = new Set<Socket>();
  const pipe = (from: Socket, to: Socket) => {
    let last = 0;
    // 타이머는 1ms 단위로 순서가 바뀔 수 있다. TCP처럼 온 순서대로 내보내려고 줄을 세운다.
    const queue: (() => void)[] = [];
    const later = (f: () => void) => {
      queue.push(f);
      last = Math.max(last, performance.now() + delay + Math.random() * jitter);
      setTimeout(() => queue.shift()!(), last - performance.now());
    };
    from.on("data", (d) => later(() => { if (!to.destroyed) to.write(d); }));
    from.on("close", () => later(() => to.destroy()));
    from.on("error", () => {});
  };
  const server = createServer((a) => {
    const b = connect(target, "127.0.0.1");
    for (const s of [a, b]) { s.setNoDelay(true); open.add(s); s.on("close", () => open.delete(s)); }
    pipe(a, b);
    pipe(b, a);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const cut = () => { for (const s of open) s.destroy(); };
  return { port: (server.address() as AddressInfo).port, cut, close: () => { cut(); server.close(); } };
}
