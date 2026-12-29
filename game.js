// Правила «Замри!». Здесь нет сети: только состояние комнаты.
import { PRODUCTS } from './public/products.js';

export const TUNE = {
  maxPlayers: 250,
  ready: 4, // секунд на «поднимите телефоны»
  dance: [5, 9.5], // сколько играет музыка, случайно в этих пределах
  danceMin: 4, // раньше этого ведущий остановить музыку не может
  freeze: 3.6, // сколько надо стоять неподвижно
  grace: 0.9, // первые мгновения прощаем: пока сигнал дошёл и рука остановилась
  wait: 0.6, // ждём последние отчёты телефонов
  reveal: 3.2, // показываем вылетевших
  limit: 2.2, // допустимое движение в первом раунде, м/с²
  limitStep: 0.86, // каждый раунд строже
  limitMin: 0.55,
  maxOut: 0.6, // больше этой доли за раунд не выгоняем, чтобы игра не кончилась сразу
};
// Какая доля вылетает за раунд, даже если все стояли хорошо: самые подвижные.
export const PACE = { short: 0.4, medium: 0.28, long: 0.18 };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export class Game {
  constructor(random = Math.random) {
    this.random = random;
    this.phase = 'lobby'; // lobby → ready → dance → freeze → reveal → dance … → results
    this.pace = 'medium';
    this.players = new Map();
    this.banned = new Set();
    this.round = 0;
    this.t = 0; // секунд с начала фазы
    this.total = 0;
    this.out = []; // вылетевшие в последнем раунде
  }

  get limit() { return Math.max(TUNE.limitMin, TUNE.limit * TUNE.limitStep ** (this.round - 1)); }
  alive() { return [...this.players.values()].filter((p) => p.alive); }

  add(id, name, { bot = false } = {}) {
    if (this.players.size >= TUNE.maxPlayers) return null;
    const nums = new Set();
    const names = new Set();
    for (const p of this.players.values()) { nums.add(p.num); names.add(p.name.toLowerCase()); }
    let num = 1;
    while (nums.has(num)) num++;
    const base = cleanName(name) || `Игрок ${num}`;
    let unique = base;
    for (let i = 2; names.has(unique.toLowerCase()); i++) unique = `${base} ${i}`;
    const p = {
      id, bot, num, name: unique, pr: (num - 1) % PRODUCTS.length, online: true,
      playing: false, alive: false, shake: 0, energy: 0, score: null, flat: false, place: 0, reason: '', lasted: 0,
      skill: this.random(),
    };
    this.players.set(id, p);
    return p;
  }

  remove(id) { this.players.delete(id); }

  start() {
    if (this.phase !== 'lobby' && this.phase !== 'results') return false;
    const list = [...this.players.values()].filter((p) => p.online);
    if (list.length < 2) return false;
    for (const p of this.players.values()) Object.assign(p, { playing: p.online, alive: p.online, place: 0, reason: '', lasted: 0, shake: 0 });
    this.total = list.length;
    this.round = 0;
    this.out = [];
    this.go('ready');
    return true;
  }

  toLobby() {
    for (const p of this.players.values()) Object.assign(p, { playing: false, alive: false, place: 0, reason: '', shake: 0 });
    this.round = 0;
    this.out = [];
    this.go('lobby');
  }

  go(phase) {
    this.phase = phase;
    this.t = 0;
    if (phase === 'dance') {
      this.round++;
      const [a, b] = TUNE.dance;
      this.danceFor = a + this.random() * (b - a);
      for (const p of this.players.values()) Object.assign(p, { energy: 0, score: null, flat: false });
    }
  }

  // Ведущий может остановить музыку сам.
  stopMusic() {
    if (this.phase === 'dance' && this.t >= TUNE.danceMin) this.go('freeze');
  }

  onDance(id, shake, energy) {
    const p = this.players.get(id);
    if (!p || !isNum(shake) || !isNum(energy)) return;
    p.shake = clamp(shake, 0, 1);
    // Последний отчёт мог прийти уже после сигнала, засчитываем и его.
    if (this.phase === 'dance' || (this.phase === 'freeze' && this.t < 1)) p.energy = Math.max(p.energy, clamp(energy, 0, 1));
  }

  onFreeze(id, round, score, flat) {
    const p = this.players.get(id);
    if (!p?.alive || this.phase !== 'freeze' || round !== this.round || !isNum(score)) return;
    p.score = Math.max(p.score ?? 0, clamp(score, 0, 99));
    p.flat ||= flat === true;
  }

  tick(dt) {
    this.t += dt;
    for (const p of this.players.values()) if (p.bot) this.botMove(p);
    if (this.phase === 'ready' && this.t >= TUNE.ready) this.go('dance');
    else if (this.phase === 'dance' && this.t >= this.danceFor) this.go('freeze');
    else if (this.phase === 'freeze' && this.t >= TUNE.freeze + TUNE.wait) { this.judge(); this.go('reveal'); }
    else if (this.phase === 'reveal' && this.t >= TUNE.reveal) this.go(this.alive().length > 1 ? 'dance' : 'results');
  }

  judge() {
    const alive = this.alive();
    for (const p of alive) {
      p.lasted = this.round;
      p.reason = p.score === null ? 'link' : p.energy < 1 ? 'cold' : p.flat ? 'flat' : p.score > this.limit ? 'moved' : '';
      p.bad = (p.score ?? 0) + { link: 1000, cold: 300, flat: 200, moved: 100, '': 0 }[p.reason];
    }
    // лучшие в начале
    alive.sort((a, b) => a.bad - b.bad || this.random() - 0.5);
    const failed = alive.filter((p) => p.reason).length;
    const quota = Math.ceil(alive.length * PACE[this.pace]);
    const cap = alive.length > 6 ? Math.floor(alive.length * TUNE.maxOut) : alive.length - 1;
    const outCount = clamp(Math.max(failed, quota), 1, cap);
    const stay = alive.length - outCount;
    alive.forEach((p, i) => {
      if (i < stay) { p.reason = ''; return; }
      p.alive = false;
      p.place = i + 1;
      p.reason ||= 'most';
    });
    if (stay === 1) alive[0].place = 1;
    this.out = alive.slice(stay);
  }

  botMove(p) {
    if (this.phase === 'dance') { p.shake = 0.35 + 0.65 * Math.abs(Math.sin(this.t * 3 + p.num)); if (this.t > 2) p.energy = 1; }
    else p.shake = 0;
    if (this.phase === 'freeze' && p.alive && p.score === null && this.t > 1) p.score = 0.1 + (0.4 + p.skill) * this.random() ** 3 * 3;
  }

  roster() {
    return {
      t: 'roster', max: TUNE.maxPlayers, round: this.round, total: this.total,
      players: [...this.players.values()].map((p) => ({
        id: p.id, num: p.num, name: p.name, pr: p.pr, bot: p.bot, online: p.online, playing: p.playing, alive: p.alive, place: p.place,
      })),
      out: this.out.map((p) => ({ num: p.num, name: p.name, reason: p.reason })),
    };
  }

  frame() {
    const moving = this.phase === 'dance' || this.phase === 'lobby';
    return {
      t: 'frame', phase: this.phase, round: this.round, pace: this.pace, time: Math.round(this.t * 10) / 10,
      alive: this.alive().length, total: this.total, canStop: this.phase === 'dance' && this.t >= TUNE.danceMin,
      s: moving ? [...this.players.values()].filter((p) => p.shake > 0.04 && (p.alive || this.phase === 'lobby')).map((p) => [p.num, Math.round(p.shake * 100)]) : [],
    };
  }

  results() {
    const list = [...this.players.values()].filter((p) => p.playing && p.place).sort((a, b) => a.place - b.place);
    return { t: 'results', total: this.total, rounds: this.round, top: list.slice(0, 10).map(({ num, name, pr, place }) => ({ num, name, pr, place })) };
  }
}

export const cleanName = (s) => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 18).trim();
