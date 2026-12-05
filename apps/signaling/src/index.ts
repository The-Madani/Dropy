import { createDropyServer } from './server.ts';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const tls =
  process.env.TLS_KEY && process.env.TLS_CERT
    ? { key: process.env.TLS_KEY, cert: process.env.TLS_CERT }
    : undefined;
const { server, wss } = createDropyServer({
  serve: process.argv.includes('--serve'),
  discovery: process.env.DROPY_DISCOVERY !== 'off',
  allowedOrigins: process.env.APP_ORIGINS?.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  tls,
});
server.listen(port, host, () =>
  console.log(
    `Dropy signaling${process.argv.includes('--serve') ? ' + web' : ''}: ${tls ? 'https' : 'http'}://${host}:${port}`,
  ),
);
function stop() {
  for (const ws of wss.clients) {
    ws.close(1001, 'Server stopping');
  }
  wss.close();
  server.close();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
