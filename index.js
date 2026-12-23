import Schema from '@deepseek-ai/schemastery';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';

// 画图插件的可调参数：ComfyUI 地址与可选的默认底模。
// 字段必须 .volatile()：设置面板的 mutate 只接受 volatile 字段（就地更新，不重启）。
export const Config = Schema.object({
  serverUrl: Schema.string().default('http://192.168.3.31:8188').volatile(),
  checkpoint: Schema.string().default('').volatile(),
});

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
// 最小 WS 帧编码（服务端→客户端，无掩码，文本帧）。
function wsFrame(text) {
  const payload = Buffer.from(text);
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x81, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}
// 最小 WS 帧解码（客户端→服务端，带掩码）。返回文本或 null；close 帧返回 ''。
function wsUnframe(buf) {
  if (buf.length < 2) return null;
  const op = buf[0] & 0x0f;
  if (op === 0x8) return '';
  let len = buf[1] & 0x7f;
  let off = 2;
  if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
  const mask = buf.subarray(off, off + 4);
  off += 4;
  const data = Buffer.from(buf.subarray(off, off + len));
  for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
  return data.toString('utf8');
}

// Host 半部：两个同源代理，绕开浏览器对 ComfyUI 的 CORS 限制。
//   /dsh-draw/proxy?url=<http 地址>   —— HTTP 转发（提交/轮询/取图/底模列表）
//   /dsh-draw/ws?url=<ws 地址>        —— WebSocket 升级代理（每步进度推送）
// 注意：Host 模块在进程内缓存，改本文件需重启 DSH 进程才生效。
export function apply(ctx, config) {
  // Host 持有一条到 ComfyUI 的 WS（clientId 与提交一致），把最新进度存内存；
  // 页面在 Electron 里 base 是 dsh-app://app/，WebSocket 连不上自定义 scheme，
  // 故进度改由 Client 轮询 /dsh-draw/progress 取。
  let lastProgress = null;
  // 启动时 apply 可能早于 webServer 挂载：先取，取不到就等 inject 回调再注册。
  const reg = (ws, serverUrl) => ctx.effect(() => {
    let up = null;
    try {
      up = new WebSocket(serverUrl.replace(/^http/, 'ws') + '/ws?clientId=dsh-plugin-draw');
      up.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data);
          if (m.type === 'progress' && m.data) lastProgress = { pid: m.data.prompt_id, v: m.data.value, max: m.data.max };
        } catch { /* 忽略 */ }
      };
    } catch { /* WS 不可用则进度缺省 */ }
    const dHttp = ws.register({
      kind: 'prefix',
      path: '/dsh-draw',
      auth: 'anonymous',
      handler: async (req, res) => {
        try {
          const u = new URL(req.url, 'http://localhost');
          if (u.pathname === '/dsh-draw/progress') {
            const pid = u.searchParams.get('pid');
            const hit = lastProgress && lastProgress.pid === pid ? lastProgress : null;
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(hit || {}));
            return;
          }
          const target = u.searchParams.get('url');
          if (!target || !/^https?:\/\//i.test(target)) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('missing or bad url');
            return;
          }
          // 载体对命名路由只放行 GET/HEAD；POST 语义由参数 m/b 携带，handler 代为发起。
          const method = (u.searchParams.get('m') || req.method || 'GET').toUpperCase();
          const headers = {};
          let body;
          if (method !== 'GET' && method !== 'HEAD') {
            headers['Content-Type'] = req.headers['content-type'] || 'application/json';
            body = u.searchParams.get('b') || undefined;
          }
          const resp = await fetch(target, { method, headers, body });
          res.writeHead(resp.status, {
            'Content-Type': resp.headers.get('content-type') || 'application/octet-stream',
            'Cache-Control': 'no-store',
          });
          if (resp.body) await Readable.fromWeb(resp.body).pipe(res);
          else res.end();
        } catch (e) {
          try {
            res.writeHead(502, { 'Content-Type': 'text/plain' });
            res.end('proxy error: ' + (e && e.message ? e.message : String(e)));
          } catch { /* 连接已断 */ }
        }
      },
    });
    const dUp = ws.registerUpgrade({
      path: '/dsh-draw/ws',
      auth: 'anonymous',
      handler: (req, socket, head) => {
        const u = new URL(req.url, 'http://localhost');
        const target = u.searchParams.get('url');
        if (!target || !/^wss?:\/\//i.test(target)) { socket.end(); return; }
        const key = req.headers['sec-websocket-key'];
        const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
        socket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n',
        );
        if (head && head.length) socket.unshift(head);
        const up = new WebSocket(target);
        up.onmessage = (ev) => { if (typeof ev.data === 'string') socket.write(wsFrame(ev.data)); };
        up.onerror = () => socket.end();
        up.onclose = () => socket.end();
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          for (;;) {
            if (buf.length < 2) break;
            const op = buf[0] & 0x0f;
            let len = buf[1] & 0x7f;
            let off = 2;
            if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
            else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
            if (buf.length < off + 4 + len) break;
            const text = wsUnframe(buf.subarray(0, off + 4 + len));
            buf = buf.subarray(off + 4 + len);
            if (text === '') { up.close(); socket.end(); return; }
            if (text && op === 0x1) up.send(text);
          }
        });
        socket.on('error', () => up.close());
        socket.on('close', () => up.close());
      },
    });
    return () => { dHttp(); dUp(); if (up) up.close(); };
  });
  const ws = ctx.get('webServer');
  if (ws) reg(ws, config.serverUrl.get() || 'http://192.168.3.31:8188');
  else ctx.inject(['webServer'], () => { const w = ctx.get('webServer'); if (w) reg(w, config.serverUrl.get() || 'http://192.168.3.31:8188'); });
}