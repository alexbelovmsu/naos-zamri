import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game, PACE, TUNE } from './game.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

/* ---------- статика ---------- */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
};
const MOUNTS = [
  ['/lib/qr/', 'node_modules/qrcode-generator/dist/'],
  ['/lib/nunito/', 'node_modules/@fontsource/nunito/'],
  ['/', 'public/'],
];
const PAGES = { '/': '/screen.html', '/play': '/play.html' };

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }).end('naos-zamri'); return; }
  url = PAGES[url] || url;
  const [prefix, dir] = MOUNTS.find(([p]) => url.startsWith(p));
  const base = path.join(ROOT, dir);
  const file = path.join(base, url.slice(prefix.length));
  if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Не найдено'); return; }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'content-length': st.size,
      'cache-control': prefix === '/' && !file.endsWith('.webp') ? 'no-cache' : 'public, max-age=86400',
      'permissions-policy': 'accelerometer=(self), gyroscope=(self)',
    });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
});

/* ---------- комнаты ---------- */

const rooms = new Map();
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // без I, L, O: их путают с цифрами

function createRoom(code, key) {
  // Экран помнит свой код: после перезапуска сервера комната оживает с тем же QR-кодом.
  if (typeof code !== 'string' || !/^[A-HJKMNP-Z]{4}$/.test(code) || typeof key !== 'string' || key.length < 30 || key.length > 40 || rooms.has(code)) {
    do code = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
    while (rooms.has(code));
    key = crypto.randomUUID();
  }
  const room = { code, key, game: new Game(), screens: new Set(), phones: new Map(), cleared: new Set(), idleAt: Date.now(), dirty: true };
  rooms.set(code, room);
  return room;
}

const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };

/* ---------- сокеты ---------- */

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024, perMessageDeflate: false });

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'host') return onHost(ws, m);
    if (m.t === 'join') return onJoin(ws, m);
    if (ws.role === 'screen') onScreen(ws.room, m);
    else if (ws.role === 'phone') onPhone(ws, m);
  });
  ws.on('close', () => onClose(ws));
});

function onHost(ws, m) {
  if (ws.role) return;
  const old = rooms.get(m.code);
  const room = old && old.key === m.key ? old : createRoom(m.code, m.key);
  Object.assign(ws, { role: 'screen', room });
  room.screens.add(ws);
  send(ws, { t: 'room', code: room.code, key: room.key });
  send(ws, room.game.roster());
  send(ws, room.game.frame());
  if (room.game.phase === 'results') send(ws, room.game.results());
}

function onJoin(ws, m) {
  if (ws.role) return;
  const room = rooms.get(String(m.code || '').toUpperCase());
  if (!room) return send(ws, { t: 'error', code: 'no-room' });
  const id = typeof m.id === 'string' && /^[\da-f]{16,40}$/.test(m.id) ? m.id : crypto.randomBytes(12).toString('hex');
  const g = room.game;
  if (g.banned.has(id)) return send(ws, { t: 'error', code: 'kicked' });
  // После «Сбросить всех» спящий телефон не должен вернуться сам: только если гость снова нажмёт кнопку входа.
  if (room.cleared.has(id)) {
    if (m.again) return send(ws, { t: 'error', code: 'reset' });
    room.cleared.delete(id);
  }
  const p = g.players.get(id) || g.add(id, m.name);
  if (!p) return send(ws, { t: 'error', code: 'full' });
  p.online = true;

  const prev = room.phones.get(id);
  Object.assign(ws, { role: 'phone', room, id });
  room.phones.set(id, ws);
  if (prev && prev !== ws) prev.close(4000, 'replaced');
  send(ws, { t: 'joined', id, num: p.num, name: p.name, pr: p.pr });
  tellPhone(room, p);
  room.dirty = true;
}

function onScreen(room, m) {
  const g = room.game;
  if (m.t === 'start') g.start();
  else if (m.t === 'freeze') g.stopMusic();
  else if (m.t === 'lobby') g.toLobby();
  else if (m.t === 'clear' && (g.phase === 'lobby' || g.phase === 'results')) clearRoom(room);
  else if (g.phase !== 'lobby') return;
  else if (m.t === 'pace' && Object.hasOwn(PACE, m.v)) g.pace = m.v;
  else if (m.t === 'bots') for (let i = 0; i < Math.min(50, m.v | 0); i++) g.add(`bot-${crypto.randomUUID()}`, BOTS[crypto.randomInt(BOTS.length)], { bot: true });
  else if (m.t === 'nobots') { for (const p of [...g.players.values()]) if (p.bot) g.remove(p.id); }
  else if (m.t === 'kick' && typeof m.id === 'string') {
    g.remove(m.id);
    const phone = room.phones.get(m.id);
    if (phone) { g.banned.add(m.id); send(phone, { t: 'error', code: 'kicked' }); phone.close(4001, 'kicked'); }
  }
  room.dirty = true;
}

function clearRoom(room) {
  const g = room.game;
  for (const p of [...g.players.values()]) { if (!p.bot) room.cleared.add(p.id); g.remove(p.id); }
  for (const phone of [...room.phones.values()]) { send(phone, { t: 'error', code: 'reset' }); phone.close(4002, 'reset'); }
  room.phones.clear();
  g.toLobby();
}

function onPhone(ws, m) {
  const g = ws.room.game;
  if (m.t === 'd') g.onDance(ws.id, m.s, m.e);
  else if (m.t === 'f') g.onFreeze(ws.id, m.r, m.s, m.flat);
}

function onClose(ws) {
  const { room } = ws;
  if (!room) return;
  room.screens.delete(ws);
  if (ws.role === 'phone' && room.phones.get(ws.id) === ws) {
    room.phones.delete(ws.id);
    const p = room.game.players.get(ws.id);
    if (p) { p.online = false; p.shake = 0; p.offAt = Date.now(); }
    room.dirty = true;
  }
  room.idleAt = Date.now();
}

const BOTS = ['Саша', 'Марина', 'Игорь', 'Лена', 'Дима', 'Ольга', 'Тимур', 'Настя', 'Снеговик', 'Снегурочка', 'Олень', 'Пингвин', 'Льдинка', 'Склад', 'Дизайнеры', 'Юристы'];

/* ---------- игровой цикл ---------- */

const toScreens = (room, msg) => {
  if (!room.screens.size) return;
  const text = JSON.stringify(msg);
  // Если проектор не успевает принимать, кадр лучше пропустить, чем копить очередь.
  for (const ws of room.screens) if (ws.readyState === 1 && (msg.t !== 'frame' || ws.bufferedAmount < 2e5)) ws.send(text);
};

function tellPhone(room, p) {
  const ws = room.phones.get(p.id);
  if (!ws || ws.bufferedAmount > 2e4) return;
  const g = room.game;
  send(ws, {
    t: 'me', phase: g.phase, round: g.round, left: room.left, total: g.total, playing: p.playing, alive: p.alive,
    place: p.place, reason: p.reason, limit: Math.round(g.limit * 100) / 100, freeze: TUNE.freeze, grace: TUNE.grace,
  });
}

// 20 шагов в секунду, 10 кадров на экран. Телефонам пишем при смене фазы и раз в две секунды.
const HZ = 20;
let last = performance.now();
let tick = 0;
setInterval(() => {
  const t = performance.now();
  const dt = Math.min((t - last) / 1000, 0.25);
  last = t;
  tick++;
  const now = Date.now();
  for (const room of rooms.values()) {
    const g = room.game;
    if (!room.screens.size && !room.phones.size) {
      if (now - room.idleAt > 10 * 60e3) rooms.delete(room.code);
      continue;
    }
    if (g.phase === 'lobby') {
      for (const p of [...g.players.values()]) if (!p.online && now - p.offAt > 30e3) { g.remove(p.id); room.dirty = true; }
    }
    g.tick(dt);
    const changed = g.phase !== room.phase;
    room.phase = g.phase;
    if (changed) { room.dirty = true; room.left = g.alive().length; }
    if (room.dirty && (changed || tick % 5 === 0)) { room.dirty = false; toScreens(room, g.roster()); }
    if (changed || tick % 2 === 0) toScreens(room, g.frame());
    if (changed && g.phase === 'results') toScreens(room, g.results());
    for (const p of g.players.values()) if (!p.bot && (changed || p.num % (HZ * 2) === tick % (HZ * 2))) tellPhone(room, p);
  }
}, 1000 / HZ);

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 15e3);

/* ---------- запуск ---------- */

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\nПорт ${PORT} занят. Возможно, игра уже запущена: http://localhost:${PORT}\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, () => console.log(`НАОС, замри! Большой экран: http://localhost:${PORT}`));
