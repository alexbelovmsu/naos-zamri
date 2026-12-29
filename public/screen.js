import { Globe } from './globe.js';
import { music } from './music.js';
import { songs } from './songs.js';
import { PRODUCTS } from './products.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(`zamri-${k}`); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(`zamri-${k}`, v); } catch { /* не критично */ } },
};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c);

const globe = new Globe($('cv'));
let roster = { players: [], out: [] };
let phase = '';

/* ---------- связь ---------- */

let ws;
const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { $('off').hidden = true; send({ t: 'host', code: store.get('code'), key: store.get('key') }); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'room') { store.set('code', m.code); store.set('key', m.key); drawJoin(m.code); }
    else if (m.t === 'roster') setRoster(m);
    else if (m.t === 'frame') setFrame(m);
    else if (m.t === 'results') drawResults(m);
  };
  ws.onclose = () => { $('off').hidden = false; music.stop(); setTimeout(connect, 1000); };
}

function drawJoin(code) {
  $('url').replaceChildren(`${location.host}/play`, el('br'), 'код ', el('b', '', code));
  const qr = window.qrcode(0, 'M');
  qr.addData(`${location.origin}/play?r=${code}`);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

/* ---------- состав ---------- */

const chips = new Map();
function setRoster(m) {
  roster = m;
  const { players } = m;
  const n = players.filter((p) => p.online).length;
  $('n').textContent = n;
  $('nw').textContent = n >= m.max ? 'мест больше нет' : `${plural(n, 'игрок', 'игрока', 'игроков')} в шаре`;
  $('start').disabled = n < 2;
  $('start').textContent = n < 2 ? 'Нужны двое' : 'Старт';
  $('nobots').disabled = !players.some((p) => p.bot);
  $('clear').disabled = !players.length;
  for (const [id, b] of chips) if (!players.some((p) => p.id === id)) { b.remove(); chips.delete(id); }
  for (const p of players) {
    let b = chips.get(p.id);
    if (!b) {
      b = el('button', '', p.name);
      b.title = 'Нажмите дважды, чтобы убрать';
      b.onclick = () => twice(b, `Убрать ${p.name}?`, p.name, () => send({ t: 'kick', id: p.id }));
      chips.set(p.id, b);
      $('wall').prepend(b);
    }
    b.classList.toggle('off', !p.online);
  }
  $('wall').style.fontSize = `calc(var(--u)*${n > 60 ? 1.05 : n > 25 ? 1.25 : 1.55})`;
  syncGlobe();
}
function syncGlobe() {
  const inLobby = phase === 'lobby' || phase === '';
  globe.setPlayers(roster.players.filter((p) => (inLobby ? p.online : p.alive)));
}
function twice(b, ask, label, act) {
  if (b.classList.contains('sure')) { clearTimeout(b.timer); b.classList.remove('sure'); b.textContent = label; act(); return; }
  b.classList.add('sure'); b.textContent = ask;
  b.timer = setTimeout(() => { b.classList.remove('sure'); b.textContent = label; }, 2800);
}

/* ---------- ход игры ---------- */

const WORDS = { lobby: 'НАОС, ЗАМРИ!', ready: 'ТЕЛЕФОНЫ ВВЕРХ!', dance: 'ТРЯСИТЕ!', freeze: 'ЗАМРИ!', results: 'ПОБЕДА!' };
const WHY = { moved: 'пошевелились', cold: 'мало трясли', flat: 'положили телефон', link: 'пропала связь', most: 'двигались больше других' };

function setFrame(f) {
  if (f.phase !== phase) {
    const was = phase;
    phase = f.phase;
    document.body.dataset.phase = phase;
    globe.setPhase(phase);
    const n = roster.out.length;
    globe.setWord(phase === 'reveal' ? `${plural(n, 'ВЫЛЕТЕЛ', 'ВЫЛЕТЕЛИ', 'ВЫЛЕТЕЛИ')}: ${n}` : WORDS[phase], phase === 'freeze');
    syncGlobe();
    if (phase === 'dance') music.play(f.round); else music.stop();
    if (was && phase === 'ready') music.fx('ready');
    if (was && phase === 'freeze') music.fx('freeze');
    if (was && phase === 'reveal') music.fx('out');
    if (phase === 'results') { globe.party(); if (was) music.fx('win'); }
    if (phase === 'reveal') drawOut();
    if (phase === 'ready') { $('outh').textContent = 'Кто вылетит?'; $('outs').replaceChildren(); $('why').textContent = ''; }
  }
  globe.setShakes(f.s);
  $('alive').textContent = f.alive;
  $('of').textContent = `из ${f.total}`;
  $('round').textContent = f.round ? `Раунд ${f.round}` : '';
  $('stopmusic').disabled = !f.canStop;
  if (phase === 'freeze') $('bari').style.transform = `scaleX(${Math.max(0, 1 - f.time / 3.6)})`;
  for (const b of $('pace').children) b.setAttribute('aria-pressed', b.dataset.v === f.pace);
}

function drawOut() {
  const { out } = roster;
  $('outh').textContent = `${plural(out.length, 'Вылетел', 'Вылетели', 'Вылетели')} в раунде ${roster.round}`;
  $('outs').replaceChildren(...out.slice(0, 24).map((p) => el('span', '', p.name)), ...(out.length > 24 ? [el('span', '', `и ещё ${out.length - 24}`)] : []));
  $('outs').style.fontSize = out.length > 10 ? '1em' : '1.35em';
  const by = {};
  for (const p of out) by[p.reason] = (by[p.reason] || 0) + 1;
  $('why').textContent = Object.entries(by).map(([k, v]) => `${WHY[k]}: ${v}`).join(', ');
}

function drawResults(m) {
  const [first, ...rest] = m.top;
  if (!first) return;
  $('wname').textContent = first.name;
  $('wsub').textContent = `${m.rounds} ${plural(m.rounds, 'раунд', 'раунда', 'раундов')} без лишнего движения, ${m.total - 1} ${plural(m.total - 1, 'соперник', 'соперника', 'соперников')} позади`;
  $('places').replaceChildren(...rest.map((p) => {
    const row = el('div'); const img = el('img');
    img.src = `/products/${PRODUCTS[p.pr].id}.webp`; img.alt = '';
    row.append(el('b', '', p.place), img, el('span', '', p.name));
    return row;
  }));
}

/* ---------- кнопки ---------- */

const start = () => { music.unlock(); send({ t: 'start' }); };
$('start').onclick = start;
$('again').onclick = start;
$('back').onclick = () => send({ t: 'lobby' });
$('stop').onclick = () => twice($('stop'), 'Точно закончить?', 'Закончить', () => send({ t: 'lobby' }));
$('stopmusic').onclick = () => send({ t: 'freeze' });
$('bots').onclick = () => send({ t: 'bots', v: 10 });
$('nobots').onclick = () => send({ t: 'nobots' });
$('clear').onclick = () => twice($('clear'), 'Точно сбросить?', 'Сбросить всех', () => send({ t: 'clear' }));
$('pace').onclick = (e) => { if (e.target.dataset.v) send({ t: 'pace', v: e.target.dataset.v }); };
$('full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
};
$('mute').onclick = () => {
  music.on = !music.on;
  if (!music.on) music.stop(); else music.unlock();
  $('mute').textContent = music.on ? 'Звук вкл' : 'Звук выкл';
  $('mute').setAttribute('aria-pressed', !music.on);
};
/* ---------- свои песни ---------- */

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function drawSongs(note) {
  const { list } = songs;
  $('songs').textContent = list.length ? `Музыка: ${list.length}` : 'Музыка';
  $('minfo').textContent = note || (list.length
    ? 'Песни меняются по раундам и хранятся только в этом браузере. Справа секунда, с которой песня начинается: подберите припев.'
    : 'Сейчас играют встроенные новогодние мелодии. Добавьте свои песни с этого компьютера, в интернет они не попадут.');
  $('mclear').disabled = !list.length;
  $('mlist').replaceChildren(...list.map((t) => {
    const row = el('div');
    const play = el('button', '', '▶'); play.setAttribute('aria-label', `Послушать: ${t.name}`);
    play.onclick = () => { songs.preview(t); };
    const name = el('span', '', `${t.name} (${mmss(t.length)})`); name.title = t.name;
    const label = el('label', '', 'с '); const from = el('input');
    Object.assign(from, { type: 'number', min: 0, max: Math.max(0, Math.floor(t.length) - 5), value: Math.round(t.start) });
    from.onchange = () => { songs.setStart(t, Number(from.value)); from.value = Math.round(t.start); songs.preview(t); };
    label.append(from, ' сек');
    const del = el('button', '', '×'); del.setAttribute('aria-label', `Убрать: ${t.name}`);
    del.onclick = async () => { await songs.remove(t); drawSongs(); };
    row.append(play, name, label, del);
    return row;
  }));
}
$('songs').onclick = () => { drawSongs(); $('mbox').showModal(); };
$('mclose').onclick = () => $('mbox').close();
$('mbox').onclose = () => songs.stop();
$('madd').onclick = () => $('mfile').click();
$('mclear').onclick = async () => { await songs.clear(); drawSongs(); };
$('mfile').onchange = async () => {
  const files = [...$('mfile').files];
  $('mfile').value = '';
  $('madd').disabled = true;
  const bad = [];
  for (const [i, f] of files.entries()) {
    drawSongs(`Загружаю ${i + 1} из ${files.length}…`);
    try { await songs.add(f); } catch { bad.push(f.name); }
  }
  $('madd').disabled = false;
  drawSongs(bad.length ? `Не получилось открыть: ${bad.join(', ')}` : '');
};
songs.load().then(() => drawSongs());

addEventListener('keydown', (e) => { if (e.code === 'Space' && phase === 'dance' && !$('mbox').open) { e.preventDefault(); send({ t: 'freeze' }); } });
connect();
