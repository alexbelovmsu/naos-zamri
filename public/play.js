import { PRODUCTS } from './products.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* приватный режим */ } },
};
const view = (v) => { document.body.dataset.view = v; };

const urlCode = (new URLSearchParams(location.search).get('r') || '').toUpperCase();
if (urlCode) { $('code').value = urlCode; $('codebox').className = 'hide'; }
$('name').value = store.get('name') || '';
const myId = store.get('id') || Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
store.set('id', myId);

/* ---------- ошибки ---------- */

const ERRORS = {
  'no-room': ['Игра не найдена', 'Проверь код на большом экране или отсканируй QR-код ещё раз.'],
  full: ['Мест больше нет', 'В шаре уже максимум игроков. Дождись следующей игры.'],
  kicked: ['Тебя убрали из игры', 'Если это ошибка, подойди к ведущему.'],
  reset: ['Игра окончена!', 'Спасибо, что играл! Хочешь ещё? Нажми кнопку.'],
  denied: ['Нет доступа к движению', 'Закрой эту вкладку полностью, отсканируй QR-код снова и нажми «Разрешить». На Android доступ к датчикам движения ещё можно включить в настройках сайта.'],
  nomotion: ['Телефон не сообщает о движении', 'Открой ссылку в Safari или Chrome, а не внутри Telegram или Instagram. На компьютере играть нельзя.'],
  replaced: ['Игра открыта в другой вкладке', 'Вернись туда или нажми кнопку, чтобы играть здесь.'],
};
let stopped = false;
function fail(code) {
  stopped = true;
  $('off').hidden = true;
  document.body.dataset.mood = '';
  [$('etitle').textContent, $('etext').textContent] = ERRORS[code];
  $('retry').textContent = code === 'reset' ? 'Сыграть ещё' : 'Попробовать ещё раз';
  if (code === 'no-room') $('codebox').className = '';
  view('error');
}
$('retry').onclick = () => { $('go').disabled = false; view('join'); };

/* ---------- датчик движения ---------- */

let seen = 0; // сколько раз датчик ответил
let still = 0; // сглаженное движение для «замри», м/с²
let shake = 0; // сила тряски
let flatNow = false;
let grav = null;
let lastAt = 0;
let energy = 0;
let worst = 0;
let flatFor = 0;

function onMotion(e) {
  const a = e.acceleration;
  const g = e.accelerationIncludingGravity;
  const hasA = a && a.x !== null && a.x !== undefined;
  if (!hasA && (!g || g.x === null || g.x === undefined)) return;
  seen++;
  const now = performance.now();
  const dt = clamp((now - lastAt) / 1000, 0.001, 0.1);
  lastAt = now;
  let m;
  if (hasA) m = Math.hypot(a.x, a.y, a.z);
  else {
    // старые телефоны отдают ускорение вместе с тяжестью: вычитаем медленную часть
    grav ||= { x: g.x, y: g.y, z: g.z };
    for (const k of ['x', 'y', 'z']) grav[k] += (g[k] - grav[k]) * Math.min(1, dt * 1.5);
    m = Math.hypot(g.x - grav.x, g.y - grav.y, g.z - grav.z);
  }
  const r = e.rotationRate;
  const turn = r ? Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0) : 0;
  still += (m + turn * 0.012 - still) * (1 - Math.exp(-dt / 0.12));
  shake += (m - shake) * (1 - Math.exp(-dt / 0.18));
  if (g && g.z !== null && g.z !== undefined) { const t = Math.hypot(g.x, g.y, g.z); flatNow = t > 5 && Math.abs(g.z) / t > 0.95; }

  if (phase === 'dance') energy = clamp(energy + (clamp(shake - 3, 0, 16) * dt) / 16, 0, 1);
  if (phase === 'freeze') {
    const t = (now - phaseAt) / 1000;
    if (t > me.grace && t < me.freeze) {
      worst = Math.max(worst, still);
      flatFor = flatNow ? flatFor + dt : 0;
      if (flatFor > 0.7) wasFlat = true;
    }
  }
}
let wasFlat = false;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function openMotion() {
  // iPhone и новые Chrome спрашивают доступ только в ответ на нажатие, поэтому это первое, что мы делаем
  const D = window.DeviceMotionEvent;
  if (!D) throw new Error('nomotion');
  let answer = '';
  if (typeof D.requestPermission === 'function') {
    try { answer = await D.requestPermission(); } catch { answer = 'denied'; }
  }
  removeEventListener('devicemotion', onMotion);
  addEventListener('devicemotion', onMotion);
  const before = seen;
  for (let i = 0; i < 15 && seen === before; i++) await wait(100);
  // Верим не ответу, а датчику: браузеры отвечают по-разному, важно, идут ли данные.
  if (seen === before) throw new Error(answer === 'denied' ? 'denied' : 'nomotion');
}

/* ---------- связь ---------- */

let ws;
let joined = false;
let ever = false;
let lost = 0;
const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

function connect() {
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws = sock;
  sock.onopen = () => send({ t: 'join', code: $('code').value.trim(), name: $('name').value, id: myId, again: ever });
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'joined') {
      joined = ever = true;
      lost = 0;
      $('off').hidden = true;
      $('who').textContent = m.name;
      $('shot').src = `/products/${PRODUCTS[m.pr].id}.webp`;
      view('game');
    } else if (m.t === 'me') show(m);
    else if (m.t === 'error') {
      if (m.code === 'no-room' && ever && ++lost < 15) sock.close();
      else fail(m.code);
    }
  };
  sock.onclose = (e) => {
    if (ws !== sock) return;
    joined = false;
    if (e.code === 4000) fail('replaced');
    if (stopped) return;
    $('off').hidden = false;
    setTimeout(() => { if (!stopped) connect(); }, 700 + Math.random() * 1200);
  };
}

$('form').onsubmit = async (e) => {
  e.preventDefault();
  if ($('code').value.trim().length !== 4) { $('codebox').className = ''; $('code').focus(); return; }
  $('go').disabled = true;
  store.set('name', $('name').value);
  document.activeElement?.blur();
  try { await openMotion(); } catch (err) { fail(err.message === 'denied' ? 'denied' : 'nomotion'); return; }
  keepAwake();
  stopped = false;
  ever = false;
  if (ws) { const old = ws; ws = null; old.close(); }
  connect();
};

/* ---------- игра ---------- */

let phase = 'lobby';
let phaseAt = 0;
let round = 0;
let me = { grace: 0.9, freeze: 3.6, limit: 2 };
const buzz = (p) => { try { navigator.vibrate?.(p); } catch { /* iOS не умеет */ } };
const WHY = {
  moved: 'Пошевелился в самый важный момент', cold: 'Маловато тряс, пока играла музыка', flat: 'Телефон нельзя класть, держи его в руке',
  link: 'Пропала связь', most: 'Стоял хорошо, но остальные ещё неподвижнее',
};

function show(m) {
  me = m;
  if (m.phase !== phase || m.round !== round) {
    phase = m.phase; round = m.round; phaseAt = performance.now();
    if (phase === 'dance') { energy = 0; if (m.alive) buzz(80); }
    if (phase === 'freeze') { worst = 0; flatFor = 0; wasFlat = false; } // не вибрируем: это сдвинет телефон
    if (phase === 'reveal' && m.playing) buzz(m.alive ? [60, 60, 60] : 400);
  }
  draw();
}

function draw() {
  const m = me;
  const live = m.playing && m.alive;
  let mood = '';
  let main = 'Готов!';
  let sub = 'Потряси для пробы: твой продукт на экране затанцует.';
  let hint = '';
  let gauge = clamp(shake / 18, 0, 1);
  if (phase !== 'lobby' && !m.playing) {
    main = 'Скоро'; sub = 'Игра уже идёт. Ты попадёшь в следующую.'; gauge = -1;
  } else if (phase !== 'lobby' && !m.alive) {
    mood = 'out'; gauge = -1;
    main = `${m.place}-й`; sub = `из ${m.total}. ${WHY[m.reason] || ''}`;
    hint = phase === 'results' ? '' : 'Следи за шаром и смеши остальных';
  } else if (phase === 'ready') {
    main = 'Держи!'; sub = 'Возьми телефон крепко, экраном к себе'; gauge = -1;
  } else if (phase === 'dance') {
    main = 'ТРЯСИ!'; gauge = energy;
    sub = energy < 1 ? 'Заполни шкалу, пока играет музыка' : 'Готово! Жди тишины…';
    hint = 'Держи крепче, вокруг люди';
  } else if (phase === 'freeze') {
    mood = 'cold'; main = 'ЗАМРИ!'; gauge = clamp(worst / m.limit, 0, 1);
    sub = flatNow ? 'Подними телефон, класть нельзя!' : worst > m.limit ? 'Ой! Кажется, дёрнулся' : 'Не дыши…';
    hint = 'Шкала полная: вылетел';
  } else if (phase === 'reveal') {
    main = 'Остался!'; sub = `В шаре ещё ${m.left}`; gauge = -1;
  } else if (phase === 'results') {
    mood = 'win'; main = 'Победа!'; sub = `Самые крепкие нервы из ${m.total}`; gauge = -1;
  }
  document.body.dataset.mood = mood;
  $('main').textContent = main;
  $('sub').textContent = sub;
  $('hint').textContent = hint;
  $('gauge').className = gauge < 0 ? 'hide' : '';
  $('fill').style.transform = `scaleX(${Math.max(0, gauge)})`;
  $('game').className = live && phase === 'dance' ? 'dance' : '';
}

setInterval(() => {
  // датчик замолчал: старые значения не должны залипнуть
  if (performance.now() - lastAt > 400) { shake *= 0.7; still *= 0.7; }
  if (document.body.dataset.view === 'game') draw();
}, 60);

let lastShake = 0;
setInterval(() => {
  if (!joined) return;
  if (phase === 'dance' && me.alive) send({ t: 'd', s: r2(clamp(shake / 18, 0, 1)), e: r2(energy) });
  else if (phase === 'freeze' && me.alive) send({ t: 'f', r: round, s: r2(worst), flat: wasFlat });
  else if (phase === 'lobby') {
    const s = r2(clamp((shake - 1) / 17, 0, 1));
    if (Math.abs(s - lastShake) > 0.05 || (s === 0 && lastShake)) { lastShake = s; send({ t: 'd', s, e: 0 }); }
  }
}, 350);
const r2 = (v) => Math.round(v * 100) / 100;

let lock;
async function keepAwake() { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* не критично */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && ever && (!lock || lock.released)) keepAwake(); });
