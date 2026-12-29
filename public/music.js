// Музыка синтезируется в браузере, файлы не нужны.
// Мелодии: «Jingle Bells» (Дж. Пирпонт, 1857) и «Deck the Halls» (валлийская народная). Обе в общественном достоянии.
import { songs } from './songs.js';

let ctx; let out; let timer; let step = 0; let next = 0; let tune; let bpm = 150;
const N = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const hz = (n) => { const m = /^([a-g])(\d)$/.exec(n); return 440 * 2 ** ((N[m[1]] + (Number(m[2]) + 1) * 12 - 69) / 12); };
// нота:длительность в восьмых
const TUNES = [
  { m: 'e5:2 e5:2 e5:4 e5:2 e5:2 e5:4 e5:2 g5:2 c5:3 d5:1 e5:8 f5:2 f5:2 f5:3 f5:1 f5:2 e5:2 e5:2 e5:1 e5:1 e5:2 d5:2 d5:2 e5:2 d5:4 g5:4 e5:2 e5:2 e5:4 e5:2 e5:2 e5:4 e5:2 g5:2 c5:3 d5:1 e5:8 f5:2 f5:2 f5:3 f5:1 f5:2 e5:2 e5:2 e5:1 e5:1 g5:2 g5:2 f5:2 d5:2 c5:8',
    b: 'c c c c f c d g c c c c f c g c' },
  { m: 'g5:3 f5:1 e5:2 d5:2 c5:2 d5:2 e5:2 c5:2 d5:1 e5:1 f5:1 d5:1 e5:3 d5:1 c5:2 b4:2 c5:4 g5:3 f5:1 e5:2 d5:2 c5:2 d5:2 e5:2 c5:2 d5:1 e5:1 f5:1 d5:1 e5:3 d5:1 c5:2 b4:2 c5:4 d5:3 e5:1 f5:2 d5:2 e5:3 f5:1 g5:2 d5:2 e5:1 f5:1 g5:2 a5:1 b5:1 c6:2 b5:2 a5:2 g5:4 g5:3 f5:1 e5:2 d5:2 c5:2 d5:2 e5:2 c5:2 a5:1 a5:1 a5:1 a5:1 g5:3 f5:1 e5:2 d5:2 c5:4',
    b: 'c c g c c c g c g c d g c c f g' },
].map((t) => {
  const grid = [];
  for (const x of t.m.split(' ')) { const [n, l] = x.split(':'); grid.push({ n, l: Number(l) }); for (let i = 1; i < l; i++) grid.push(null); }
  return { grid, bass: t.b.split(' ') };
});

const tone = (f, t, dur, type, vol) => {
  const o = new OscillatorNode(ctx, { type, frequency: f }); const g = new GainNode(ctx, { gain: 0 });
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
};
let noise;
const hiss = (t, dur, freq, vol, type = 'highpass') => {
  const s = new AudioBufferSourceNode(ctx, { buffer: noise }); const f = new BiquadFilterNode(ctx, { type, frequency: freq }); const g = new GainNode(ctx, { gain: vol });
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + dur);
};

export const music = {
  on: true,
  unlock() {
    songs.unlock();
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      noise = new AudioBuffer({ length: ctx.sampleRate, sampleRate: ctx.sampleRate });
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    ctx.resume();
  },
  play(round) {
    this.stop();
    if (!this.on) return;
    if (songs.play(round)) return; // есть свои песни: играют они
    if (!ctx) return;
    out = new GainNode(ctx, { gain: 0.9 });
    out.connect(ctx.destination);
    tune = TUNES[round % 2];
    bpm = Math.min(150 + round * 6, 215);
    step = 0; next = ctx.currentTime + 0.05;
    timer = setInterval(() => {
      const beat = 60 / bpm / 2;
      while (next < ctx.currentTime + 0.15) {
        const n = tune.grid[step % tune.grid.length];
        if (n) { tone(hz(n.n), next, Math.max(0.18, n.l * beat * 1.1), 'triangle', 0.2); tone(hz(n.n) * 2, next, 0.25, 'sine', 0.07); tone(hz(n.n) * 4.02, next, 0.12, 'sine', 0.03); }
        if (step % 4 === 0) { const b = tune.bass[Math.floor(step / 8) % 16]; tone(hz(`${b}2`) * (step % 8 ? 1.5 : 1), next, beat * 3, 'sawtooth', 0.07); hiss(next, 0.05, 160, 0.5, 'lowpass'); }
        if (step % 2 === 0) hiss(next, 0.09, 7500, step % 4 ? 0.1 : 0.05); // бубенцы
        next += beat; step++;
      }
    }, 40);
  },
  stop() {
    songs.stop();
    clearInterval(timer);
    if (out) { const o = out; o.gain.cancelScheduledValues(ctx.currentTime); o.gain.setTargetAtTime(0, ctx.currentTime, 0.008); setTimeout(() => o.disconnect(), 200); out = null; }
  },
  fx(kind) {
    if (!ctx || !this.on) return;
    out ||= (() => { const g = new GainNode(ctx, { gain: 0.9 }); g.connect(ctx.destination); return g; })();
    const t = ctx.currentTime + 0.01;
    if (kind === 'freeze') { hiss(t, 0.5, 5200, 0.35); [2093, 2637, 3136, 4186].forEach((f, i) => tone(f, t + i * 0.035, 0.9, 'sine', 0.09)); tone(70, t, 0.5, 'sine', 0.35); }
    if (kind === 'out') [392, 330, 262, 196].forEach((f, i) => tone(f, t + i * 0.12, 0.22, 'triangle', 0.18));
    if (kind === 'ready') [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.12, 0.3, 'triangle', 0.16));
    if (kind === 'win') ['c5', 'e5', 'g5', 'c6', 'g5', 'c6'].forEach((n, i) => { tone(hz(n), t + i * 0.15, i > 4 ? 1.2 : 0.25, 'triangle', 0.22); hiss(t + i * 0.15, 0.1, 7000, 0.1); });
  },
};
