import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { createDropyServer } from '../../apps/signaling/src/server';
import type { ServerMessage } from '../../packages/protocol/src';

describe('Dropy signaling authorization', () => {
  let app: ReturnType<typeof createDropyServer>;
  let base: string;
  const sockets: WebSocket[] = [];
  beforeEach(async () => {
    app = createDropyServer({ discovery: true });
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) {
      socket.terminate();
    }
    app.wss.close();
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  });
  async function connect(name: string, discoverable = true) {
    const ws = new WebSocket(base.replace('http', 'ws') + '/signal', { origin: base });
    sockets.push(ws);
    const messages: ServerMessage[] = [];
    ws.on('message', (data) => messages.push(JSON.parse(data.toString())));
    const next = async <T extends ServerMessage['type']>(
      type: T,
    ): Promise<Extract<ServerMessage, { type: T }>> => {
      for (let i = 0; i < 100; i++) {
        const index = messages.findIndex((m) => m.type === type);
        if (index >= 0) {
          return messages.splice(index, 1)[0] as Extract<ServerMessage, { type: T }>;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`No ${type} message`);
    };
    await new Promise<void>((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    const send = (data: object) => ws.send(JSON.stringify(data));
    send({ type: 'hello', version: 1, name, kind: 'laptop', discoverable });
    const welcome = await next('welcome');
    return { ws, send, next, messages, id: welcome.device.id };
  }
  it('exposes a health endpoint, never a file upload endpoint', async () => {
    expect((await (await fetch(base + '/api/health')).json()).name).toBe('Dropy');
    expect((await fetch(base + '/upload', { method: 'POST', body: 'private file' })).status).toBe(
      404,
    );
  });
  it('rejects a foreign browser origin', async () => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/signal', {
      origin: 'https://untrusted.example',
    });
    sockets.push(ws);
    const error = await new Promise<Error>((resolve) => ws.on('error', resolve));
    expect(error.message).toContain('403');
  });
  it('requires receiver approval and relays only authorized peer signaling', async () => {
    const a = await connect('A'),
      b = await connect('B'),
      c = await connect('C');
    a.send({ type: 'signal', target: b.id, data: { secret: true } });
    expect((await a.next('error')).message).toContain('Pair');
    a.send({ type: 'request', target: b.id });
    const request = await b.next('request');
    c.send({ type: 'answer', requestId: request.requestId, accept: true });
    expect((await c.next('error')).message).toContain('expired');
    b.send({ type: 'answer', requestId: request.requestId, accept: true });
    expect((await a.next('paired')).initiator).toBe(true);
    expect((await b.next('paired')).initiator).toBe(false);
    a.send({ type: 'signal', target: b.id, data: { description: 'authorized' } });
    expect((await b.next('signal')).from).toBe(a.id);
    a.send({ type: 'disconnect', target: b.id });
    await b.next('disconnected');
    a.send({ type: 'signal', target: b.id, data: {} });
    expect((await a.next('error')).message).toContain('Pair');
  });
  it('consumes invitations once, including for hidden devices', async () => {
    const a = await connect('Hidden', false),
      b = await connect('B');
    a.send({ type: 'invite' });
    const invite = await a.next('invite');
    expect(invite.code).toMatch(/^\d{8}$/);
    b.send({ type: 'join', credential: invite.token });
    expect((await a.next('request')).device.id).toBe(b.id);
    b.send({ type: 'join', credential: invite.code });
    expect((await b.next('error')).message).toContain('invalid or expired');
  });
});
