import { createServer, type IncomingMessage, type RequestListener } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync, createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  clientMessageSchema,
  type Device,
  type ServerMessage,
} from '../../../packages/protocol/src/index.ts';

type Client = {
  device: Device;
  resume: string;
  ws: WebSocket;
  discoverable: boolean;
  local: boolean;
  peers: Set<string>;
  expires: number;
  attempts: number;
  attemptWindow: number;
};
type Invite = { owner: string; token: string; code: string; expires: number };
type Pending = { from: string; to: string; expires: number };
const privateIp = (ip = '') =>
  /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.replace(/^::ffff:/, ''));

export function createDropyServer(
  options: {
    serve?: boolean;
    discovery?: boolean;
    allowedOrigins?: string[];
    tls?: { key: string; cert: string };
  } = {},
) {
  const clients = new Map<string, Client>();
  const invites = new Map<string, Invite>();
  const pending = new Map<string, Pending>();
  const codeAttempts = new Map<string, { count: number; reset: number }>();
  const knownHosts = new Set([
    'localhost',
    '127.0.0.1',
    '[::1]',
    ...Object.values(networkInterfaces())
      .flat()
      .filter(Boolean)
      .map((i) => i!.address),
  ]);
  const origins = new Set([
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
    ...(options.allowedOrigins ?? []),
  ]);
  const root = resolve('dist');
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'Cache-Control': 'no-store',
  };
  function hostAllowed(req: IncomingMessage) {
    try {
      const host = new URL(`http://${req.headers.host}`).hostname;
      return knownHosts.has(host) || [...origins].some((o) => new URL(o).hostname === host);
    } catch {
      return false;
    }
  }
  const handler: RequestListener = (req, res) => {
    if (!hostAllowed(req)) {
      res.writeHead(403).end();
      return;
    }
    if (req.headers.origin && origins.has(req.headers.origin)) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    }
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path === '/api/health') {
      res
        .writeHead(200, { ...headers, 'Content-Type': 'application/json' })
        .end(JSON.stringify({ name: 'Dropy', version: 1 }));
      return;
    }
    if (path === '/api/config') {
      const local = privateIp(req.socket.remoteAddress);
      const urls = local
        ? [...knownHosts]
            .filter((h) => !['[::1]', 'localhost', '127.0.0.1'].includes(h) && !h.includes(':'))
            .map(
              (h) =>
                `${options.tls ? 'https' : 'http'}://${h}:${(req.socket.address() as { port: number }).port}`,
            )
        : [];
      res
        .writeHead(200, { ...headers, 'Content-Type': 'application/json' })
        .end(JSON.stringify({ discovery: !!options.discovery && local, urls }));
      return;
    }
    if (!options.serve || !['GET', 'HEAD'].includes(req.method ?? '')) {
      res.writeHead(404).end();
      return;
    }
    let file: string;
    try {
      file = resolve(root, `.${decodeURIComponent(path)}`);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
      if (extname(path)) {
        res.writeHead(404).end();
        return;
      }
      file = resolve(root, 'index.html');
    }
    if (!existsSync(file)) {
      res.writeHead(503).end('Build Dropy first: npm run build');
      return;
    }
    const types: Record<string, string> = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.woff2': 'font/woff2',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.json': 'application/json',
    };
    res.writeHead(200, {
      ...headers,
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
    });
    if (req.method === 'HEAD') {
      res.end();
    } else {
      createReadStream(file).pipe(res);
    }
  };
  const server = options.tls
    ? createHttpsServer(
        { key: readFileSync(options.tls.key), cert: readFileSync(options.tls.cert) },
        handler,
      )
    : createServer(handler);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const send = (c: Client | undefined, message: ServerMessage) => {
    if (c?.ws.readyState === WebSocket.OPEN) {
      c.ws.send(JSON.stringify(message));
    }
  };
  function broadcast() {
    for (const c of clients.values()) {
      const devices =
        options.discovery && c.local && c.discoverable
          ? [...clients.values()]
              .filter(
                (d) => d !== c && d.local && d.discoverable && d.ws.readyState === WebSocket.OPEN,
              )
              .map((d) => d.device)
          : [];
      send(c, { type: 'devices', devices });
    }
  }
  function remove(id: string) {
    const c = clients.get(id);
    if (!c) {
      return;
    }
    for (const peerId of c.peers) {
      clients.get(peerId)?.peers.delete(id);
      send(clients.get(peerId), { type: 'disconnected', id });
    }
    clients.delete(id);
    for (const [token, invite] of invites) {
      if (invite.owner === id) {
        invites.delete(token);
      }
    }
    for (const [rid, r] of pending) {
      if (r.from === id || r.to === id) {
        pending.delete(rid);
      }
    }
  }
  const connections = new Map<string, number>();
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin;
    let validOrigin = false;
    try {
      validOrigin =
        !!origin &&
        (origins.has(origin) ||
          (knownHosts.has(new URL(origin).hostname) && new URL(origin).host === req.headers.host));
    } catch {
      /* invalid origin */
    }
    const ip = req.socket.remoteAddress ?? '';
    if (
      req.url !== '/signal' ||
      !hostAllowed(req) ||
      !validOrigin ||
      (connections.get(ip) ?? 0) >= 24 ||
      wss.clients.size >= 256
    ) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    connections.set(ip, (connections.get(ip) ?? 0) + 1);
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.once('close', () => {
        const n = (connections.get(ip) ?? 1) - 1;
        if (n) {
          connections.set(ip, n);
        } else {
          connections.delete(ip);
        }
      });
      wss.emit('connection', ws, req);
    });
  });
  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    let client: Client | undefined;
    let count = 0,
      windowStart = Date.now();
    const helloTimeout = setTimeout(() => {
      if (!client) {
        ws.close(1008, 'Hello required');
      }
    }, 5000);
    const error = (message: string) =>
      ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: 'error', message }));
    const requestPair = (target: Client | undefined) => {
      if (!client || !target || target === client || target.ws.readyState !== WebSocket.OPEN) {
        error('This device is not available.');
        return;
      }
      if (client.peers.has(target.device.id)) {
        error('This device is already paired.');
        return;
      }
      if (
        [...pending.values()].some((p) => p.from === client!.device.id && p.to === target.device.id)
      ) {
        error('A connection request is already waiting.');
        return;
      }
      const requestId = randomUUID();
      pending.set(requestId, {
        from: client.device.id,
        to: target.device.id,
        expires: Date.now() + 60000,
      });
      send(target, { type: 'request', requestId, device: client.device });
      send(client, { type: 'requested', device: target.device });
    };
    ws.on('message', (bytes) => {
      if (Date.now() - windowStart > 10000) {
        count = 0;
        windowStart = Date.now();
      }
      if (++count > 150) {
        ws.close(1008, 'Rate limit');
        return;
      }
      let parsed;
      try {
        parsed = clientMessageSchema.safeParse(JSON.parse(bytes.toString()));
      } catch {
        error('Invalid message.');
        return;
      }
      if (!parsed.success) {
        error('Unsupported message.');
        return;
      }
      const msg = parsed.data;
      if (msg.type === 'hello') {
        if (client) {
          return;
        }
        const previous = msg.resume
          ? [...clients.values()].find((c) => c.resume === msg.resume && c.expires > Date.now())
          : undefined;
        if (previous) {
          previous.ws.close(1000, 'Reconnected');
          previous.ws = ws;
          previous.expires = Infinity;
          previous.device.name = msg.name;
          previous.discoverable = msg.discoverable;
          client = previous;
        } else {
          client = {
            device: { id: randomUUID(), name: msg.name, kind: msg.kind },
            resume: randomBytes(32).toString('hex'),
            ws,
            local:
              privateIp(req.socket.remoteAddress) &&
              !req.headers['x-forwarded-for'] &&
              !req.headers.forwarded,
            discoverable: msg.discoverable,
            peers: new Set(),
            expires: Infinity,
            attempts: 0,
            attemptWindow: Date.now(),
          };
          clients.set(client.device.id, client);
        }
        clearTimeout(helloTimeout);
        send(client, {
          type: 'welcome',
          device: client.device,
          resume: client.resume,
          discovery: !!options.discovery && client.local,
        });
        broadcast();
        return;
      }
      if (!client || client.ws !== ws) {
        ws.close(1008, 'Hello required');
        return;
      }
      switch (msg.type) {
        case 'update':
          client.device.name = msg.name;
          client.discoverable = msg.discoverable;
          broadcast();
          break;
        case 'invite': {
          for (const [key, inv] of invites) {
            if (inv.owner === client.device.id) {
              invites.delete(key);
            }
          }
          let code: string;
          do {
            code = randomInt(10000000, 100000000).toString();
          } while ([...invites.values()].some((i) => i.code === code));
          const invite = {
            owner: client.device.id,
            code,
            token: randomBytes(32).toString('hex'),
            expires: Date.now() + 120000,
          };
          invites.set(invite.token, invite);
          send(client, { type: 'invite', ...invite });
          break;
        }
        case 'join': {
          const ip = req.socket.remoteAddress ?? '';
          let attempts = codeAttempts.get(ip);
          if (!attempts || attempts.reset < Date.now()) {
            attempts = { count: 0, reset: Date.now() + 60000 };
            codeAttempts.set(ip, attempts);
          }
          if (++attempts.count > 5) {
            error('Too many attempts. Please wait one minute.');
            break;
          }
          const invite = [...invites.values()].find(
            (i) => i.token === msg.credential || i.code === msg.credential,
          );
          if (!invite || invite.expires < Date.now() || invite.owner === client.device.id) {
            error('This code is invalid or expired.');
            break;
          }
          invites.delete(invite.token);
          requestPair(clients.get(invite.owner));
          break;
        }
        case 'request': {
          const target = clients.get(msg.target);
          if (
            !options.discovery ||
            !client.local ||
            !client.discoverable ||
            !target?.local ||
            !target.discoverable
          ) {
            error('Use a pairing code to connect.');
            break;
          }
          requestPair(target);
          break;
        }
        case 'answer': {
          const request = pending.get(msg.requestId);
          if (!request || request.to !== client.device.id || request.expires < Date.now()) {
            error('This request expired.');
            break;
          }
          pending.delete(msg.requestId);
          const from = clients.get(request.from);
          if (!from || from.ws.readyState !== WebSocket.OPEN) {
            error('The other device went offline.');
            break;
          }
          if (!msg.accept) {
            send(from, {
              type: 'error',
              message: `${client.device.name} declined the connection.`,
            });
            break;
          }
          client.peers.add(from.device.id);
          from.peers.add(client.device.id);
          send(client, { type: 'paired', device: from.device, initiator: false });
          send(from, { type: 'paired', device: client.device, initiator: true });
          break;
        }
        case 'signal':
          if (!client.peers.has(msg.target)) {
            error('Pair with this device first.');
            break;
          }
          send(clients.get(msg.target), { type: 'signal', from: client.device.id, data: msg.data });
          break;
        case 'disconnect':
          client.peers.delete(msg.target);
          clients.get(msg.target)?.peers.delete(client.device.id);
          send(clients.get(msg.target), { type: 'disconnected', id: client.device.id });
          break;
      }
    });
    ws.on('error', () => {
      /* Close handler owns cleanup. */
    });
    ws.on('close', () => {
      clearTimeout(helloTimeout);
      if (client?.ws === ws) {
        client.expires = Date.now() + 120000;
        broadcast();
      }
    });
  });
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [ip, attempts] of codeAttempts) {
      if (attempts.reset < now) {
        codeAttempts.delete(ip);
      }
    }
    for (const [key, inv] of invites) {
      if (inv.expires < now) {
        invites.delete(key);
      }
    }
    for (const [id, r] of pending) {
      if (r.expires < now) {
        send(clients.get(r.from), { type: 'error', message: 'The connection request expired.' });
        pending.delete(id);
      }
    }
    for (const [id, c] of clients) {
      if (c.expires < now) {
        remove(id);
      }
    }
    for (const ws of wss.clients) {
      if ((ws as WebSocket & { alive?: boolean }).alive === false) {
        ws.terminate();
      } else {
        (ws as WebSocket & { alive?: boolean }).alive = false;
        ws.ping();
      }
    }
  }, 15000);
  wss.on('connection', (ws) =>
    ws.on('pong', () => {
      (ws as WebSocket & { alive?: boolean }).alive = true;
    }),
  );
  server.on('close', () => clearInterval(cleanup));
  return { server, wss };
}
