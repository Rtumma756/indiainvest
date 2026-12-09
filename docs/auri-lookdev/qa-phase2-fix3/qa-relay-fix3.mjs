// Independent QA egress relay (Phase 2 fix round, Dec 9 2026) — fresh copy of
// the established relay-auri.mjs pattern, own port. Reads credentials from
// process env only; nothing is logged or written. Listens on 127.0.0.1:PORT
// (QA_RELAY_PORT, default 18083) and adds Proxy-Authorization for CONNECTs
// to the VM egress proxy. Headless Chromium cannot do proxy auth from env,
// so it points at this relay with --proxy-server instead.
import net from "node:net";

const upstream = new URL(process.env.https_proxy || process.env.http_proxy || "");
const UP_HOST = process.env.QA_UP_HOST || upstream.hostname;
const UP_PORT = Number(upstream.port) || 3128;
const AUTH = "Basic " + Buffer.from(decodeURIComponent(upstream.username) + ":" + decodeURIComponent(upstream.password)).toString("base64");
const PORT = Number(process.env.QA_RELAY_PORT || "18083");

const server = net.createServer((client) => {
  let buf = Buffer.alloc(0);
  let handled = false;
  client.on("data", (chunk) => {
    if (handled) return;
    buf = Buffer.concat([buf, chunk]);
    const end = buf.indexOf("\r\n\r\n");
    if (end === -1) return;
    handled = true;
    const head = buf.subarray(0, end).toString("latin1");
    const [method, target] = head.split(" ");
    if (method === "CONNECT") {
      const [host, port] = target.split(":");
      const up = net.connect(UP_PORT, UP_HOST, () => {
        up.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nProxy-Authorization: ${AUTH}\r\nProxy-Connection: keep-alive\r\n\r\n`);
      });
      let upBuf = Buffer.alloc(0);
      let established = false;
      up.on("data", (d) => {
        if (established) return; // after handoff, pipes own the stream (see below)
        upBuf = Buffer.concat([upBuf, d]);
        const e = upBuf.indexOf("\r\n\r\n");
        if (e === -1) return;
        const status = upBuf.subarray(0, e).toString("latin1");
        if (!status.includes(" 200")) { client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); up.destroy(); return; }
        established = true;
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        const leftover = upBuf.subarray(e + 4);
        if (leftover.length) client.write(leftover);
        up.removeAllListeners("data");
        up.pipe(client);
        client.pipe(up);
      });
      up.on("error", () => client.end());
      client.on("error", () => up.destroy());
    } else {
      client.end("HTTP/1.1 405 Method Not Allowed\r\n\r\n");
    }
  });
  client.on("error", () => {});
});
server.listen(PORT, "127.0.0.1", () => console.log(`qa relay listening on 127.0.0.1:${PORT} -> ${UP_HOST}:${UP_PORT}`));
