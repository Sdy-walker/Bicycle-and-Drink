// HTTP(정적 파일) + WebSocket(매칭·대국) 서버. `node server/server.js` 하나로 사이트 전체가 뜹니다.
//
// 트래픽 대비:
//  - 접속 수 상한(전체 / IP당), 메시지 크기 상한, 연결별 속도 제한
//  - 죽은 연결 정리(heartbeat), 느린 수신자 차단(backpressure)
//  - 대기열·방 수 상한을 넘으면 "혼잡" 응답으로 깔끔하게 거절
//  - 정적 파일은 메모리에 올려 ETag로 재검증, 종료 신호를 받으면 새 접속만 막고 정리
// 환경 변수는 README의 "서버 설정" 표를 참고하세요.

import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Lobby } from './lobby.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};
// 밖으로 내보내는 파일은 이 경로들뿐 (server/, tests/, package.json 등은 숨김)
const PUBLIC = /^\/(index\.html|css\/[\w.-]+\.css|js\/[\w.-]+\.js)$/;

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== undefined && value !== '' ? Number(value) : fallback);

export function readConfig(env = process.env) {
  return {
    port: num(env.PORT, 8000),
    host: env.HOST ?? '0.0.0.0',
    maxConnections: num(env.MAX_CONNECTIONS, 5000),
    maxPerIp: num(env.MAX_CONNECTIONS_PER_IP, 20),
    maxPayload: 1024, // 가장 긴 정상 메시지도 100바이트 남짓
    msgPerSec: num(env.MSG_PER_SEC, 10),
    msgBurst: num(env.MSG_BURST, 20),
    maxBuffered: 256 * 1024,
    heartbeatMs: num(env.HEARTBEAT_MS, 30_000),
    trustProxy: env.TRUST_PROXY === '1', // 리버스 프록시 뒤에 둘 때만 X-Forwarded-For를 믿는다
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    lobby: {
      turnMs: num(env.TURN_MS, undefined),
      graceMs: num(env.GRACE_MS, undefined),
      maxQueue: num(env.MAX_QUEUE, undefined),
      maxRooms: num(env.MAX_ROOMS, undefined),
    },
  };
}

export function createServer(overrides = {}) {
  const config = { ...readConfig(), ...overrides };
  const lobbyOptions = Object.fromEntries(Object.entries({ ...config.lobby, ...overrides.lobby }).filter(([, v]) => v !== undefined));
  const lobby = new Lobby(lobbyOptions);
  const perIp = new Map();
  const startedAt = Date.now();
  let draining = false;

  // ───────────── 정적 파일 ─────────────
  const cache = new Map();
  async function load(urlPath) {
    if (cache.has(urlPath)) return cache.get(urlPath);
    const body = await readFile(path.join(ROOT, urlPath));
    const entry = {
      body,
      type: MIME[path.extname(urlPath)] ?? 'application/octet-stream',
      etag: `"${createHash('sha1').update(body).digest('base64url')}"`,
    };
    if (process.env.NODE_ENV === 'production') cache.set(urlPath, entry);
    return entry;
  }

  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/healthz') {
      const body = JSON.stringify({ ok: !draining, uptimeSec: Math.round((Date.now() - startedAt) / 1000), connections: wss.clients.size, ...lobby.snapshot() });
      res.writeHead(draining ? 503 : 200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
      return res.end(body);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' });
      return res.end();
    }
    const urlPath = pathname === '/' ? '/index.html' : pathname;
    if (!PUBLIC.test(urlPath)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    try {
      const file = await load(urlPath);
      const headers = {
        'content-type': file.type,
        etag: file.etag,
        'cache-control': 'no-cache', // 매번 ETag로 확인 → 바뀌지 않았으면 304 (본문 전송 없음)
        'x-content-type-options': 'nosniff',
      };
      if (req.headers['if-none-match'] === file.etag) {
        res.writeHead(304, headers);
        return res.end();
      }
      res.writeHead(200, { ...headers, 'content-length': file.body.length });
      res.end(req.method === 'HEAD' ? undefined : file.body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  });
  server.keepAliveTimeout = 65_000;

  // ───────────── WebSocket ─────────────
  // perMessageDeflate는 끈다: 메시지가 작아 이득이 없고 연결마다 메모리와 CPU를 쓴다
  const wss = new WebSocketServer({ noServer: true, maxPayload: config.maxPayload, perMessageDeflate: false });

  const ipOf = (req) => {
    const forwarded = config.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
    return forwarded || req.socket.remoteAddress || 'unknown';
  };

  const reject = (socket, status, text) => {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== '/ws') return reject(socket, 404, 'Not Found');
    if (draining) return reject(socket, 503, 'Service Unavailable');
    const origin = req.headers.origin;
    if (config.allowedOrigins.length && origin && !config.allowedOrigins.includes(origin)) return reject(socket, 403, 'Forbidden');
    if (wss.clients.size >= config.maxConnections) return reject(socket, 503, 'Service Unavailable');
    const ip = ipOf(req);
    if ((perIp.get(ip) ?? 0) >= config.maxPerIp) return reject(socket, 429, 'Too Many Requests');
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, ip));
  });

  wss.on('connection', (ws, req, ip) => {
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    ws.isAlive = true;
    let tokens = config.msgBurst; // 토큰 버킷
    let refilledAt = Date.now();

    const client = {
      send(msg) {
        if (ws.readyState !== ws.OPEN) return;
        // 받는 쪽이 너무 느려 버퍼가 쌓이면 끊는다 (한 연결이 서버 메모리를 잡아먹지 못하게)
        if (ws.bufferedAmount > config.maxBuffered) return ws.terminate();
        ws.send(JSON.stringify(msg));
      },
    };

    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data, isBinary) => {
      const now = Date.now();
      tokens = Math.min(config.msgBurst, tokens + ((now - refilledAt) / 1000) * config.msgPerSec);
      refilledAt = now;
      if (tokens < 1) return ws.close(1008, 'rate limit');
      tokens -= 1;
      if (isBinary) return ws.close(1003, 'text only');
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return ws.close(1007, 'bad json');
      }
      try {
        lobby.handle(client, msg);
      } catch (err) {
        console.error('[lobby]', err);
        client.send({ t: 'error', code: 'server_error', message: '서버 오류가 발생했습니다.' });
      }
    });
    ws.on('close', () => {
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left <= 0) perIp.delete(ip);
      else perIp.set(ip, left);
      lobby.disconnect(client);
    });
    ws.on('error', () => ws.terminate());
  });

  // 응답 없는 연결 정리 (와이파이가 끊긴 휴대폰 등)
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, config.heartbeatMs);
  heartbeat.unref();

  async function close() {
    draining = true;
    clearInterval(heartbeat);
    lobby.shutdown();
    for (const ws of wss.clients) ws.close(1001, 'server restarting');
    await new Promise((resolve) => wss.close(resolve));
    await new Promise((resolve) => server.close(resolve));
  }

  return { server, wss, lobby, config, close };
}

// 직접 실행했을 때만 포트를 연다 (테스트에서는 createServer만 가져다 쓴다)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createServer();
  app.server.listen(app.config.port, app.config.host, () => {
    console.log(`Bicycle & Drink 서버: http://localhost:${app.config.port}  (최대 동시 접속 ${app.config.maxConnections})`);
  });
  const stop = (signal) => {
    console.log(`${signal} 수신, 정리 후 종료합니다.`);
    app.close().then(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}
