#!/usr/bin/env node
/**
 * HTTPS + WebSocket reverse proxy: Surface LAN → DGX presence server.
 * Galaxy reaches Surface :8465 but not DGX LAN (router client isolation).
 *
 * Default: https://0.0.0.0:8470 → http://<DGX>:8470
 */
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';
import { SPACETIME_PRESENCE_DEFAULT_PORT } from '../src/library/spacetimePresenceProtocol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CERT_DIR = process.env.PRESENCE_PROXY_CERT_DIR
  || process.env.MSF_PROXY_CERT_DIR
  || process.env.XR_PROXY_CERT_DIR
  || path.resolve(__dirname, '../certs');
const LISTEN_PORT = Number(process.env.PRESENCE_PROXY_PORT || SPACETIME_PRESENCE_DEFAULT_PORT);
const TARGET = new URL(
  process.env.PRESENCE_SPARK_URL || `http://192.168.1.158:${SPACETIME_PRESENCE_DEFAULT_PORT}`,
);

const keyPath = path.join(CERT_DIR, 'localhost-key.pem');
const certPath = path.join(CERT_DIR, 'localhost.pem');

function forward(req, res) {
  const headers = {
    ...req.headers,
    host: TARGET.host,
    'x-forwarded-host': req.headers.host || '',
    'x-forwarded-proto': 'https',
  };
  const opts = {
    protocol: TARGET.protocol,
    hostname: TARGET.hostname,
    port: TARGET.port || (TARGET.protocol === 'https:' ? 443 : 80),
    method: req.method,
    path: req.url,
    headers,
    rejectUnauthorized: false,
  };
  const upstream = (TARGET.protocol === 'https:' ? https : http).request(opts, (up) => {
    res.writeHead(up.statusCode || 502, up.headers);
    up.pipe(res);
  });
  upstream.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end(`Presence unreachable: ${err.message}`);
  });
  req.pipe(upstream);
}

const server = https.createServer({
  key: fs.readFileSync(keyPath),
  cert: fs.readFileSync(certPath),
}, forward);

server.on('upgrade', (req, socket, head) => {
  const headers = {
    ...req.headers,
    host: TARGET.host,
    'x-forwarded-host': req.headers.host || '',
    'x-forwarded-proto': 'https',
  };
  const opts = {
    protocol: TARGET.protocol,
    hostname: TARGET.hostname,
    port: TARGET.port || (TARGET.protocol === 'https:' ? 443 : 80),
    path: req.url,
    headers,
    rejectUnauthorized: false,
  };
  const liber = TARGET.protocol === 'https:' ? https : http;
  const upstream = liber.request(opts);
  upstream.on('upgrade', (upRes, upSocket) => {
    socket.write(
      `HTTP/1.1 ${upRes.statusCode} ${upRes.statusMessage}\r\n`
      + Object.entries(upRes.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')
      + '\r\n\r\n',
    );
    if (head?.length) upSocket.write(head);
    upSocket.pipe(socket);
    socket.pipe(upSocket);
  });
  upstream.on('error', () => socket.destroy());
  upstream.end();
});

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log(`Presence proxy https://0.0.0.0:${LISTEN_PORT} → ${TARGET.origin}`);
});
