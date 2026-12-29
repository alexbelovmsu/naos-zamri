// Снежный шар: внутри него танцуют и замерзают продукты.
import { PRODUCTS } from './products.js';
import { knit, frost } from './knit.js';

const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const rnd = (a, b) => a + Math.random() * (b - a);
const LEVELS = [48, 96, 192, 384, 720];

export class Globe {
  constructor(canvas) {
    this.cv = canvas;
    this.g = canvas.getContext('2d', { alpha: false });
    this.items = new Map(); // номер → фигурка
    this.phase = 'lobby';
    this.word = '';
    this.cold = 0; // 0 тепло, 1 лёд
    this.energy = 0;
    this.flakes = Array.from({ length: 260 }, () => ({ a: rnd(0, 6.28), r: Math.sqrt(Math.random()), s: rnd(0.5, 1.5), v: rnd(0.4, 1), p: rnd(0, 6) }));
    this.bits = [];
    this.falls = [];
    this.logo = Object.assign(new Image(), { src: '/logo-color.svg' });
    this.mips = PRODUCTS.map((p) => {
      const m = {};
      const img = new Image();
      img.onload = () => {
        let src = img;
        for (const h of [...LEVELS].reverse()) {
          const c = document.createElement('canvas');
          c.height = h; c.width = Math.max(1, Math.round(h * p.ratio));
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(src, 0, 0, c.width, c.height);
          m[h] = c; src = c;
        }
      };
      img.src = `/products/${p.id}.webp`;
      return m;
    });
    this.ice = this.makeIce();
    new ResizeObserver(() => this.resize()).observe(canvas);
    document.fonts.load('900 40px Nunito', 'ЗАМРИ').then(() => this.resize());
    this.resize();
    this.t = 0;
    this.last = performance.now();
    const loop = (now) => {
      const dt = Math.min(Math.max((now - this.last) / 1000, 0), 0.1);
      this.last = now;
      this.t += dt;
      this.draw(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  resize() {
    const k = Math.min(devicePixelRatio || 1, 1.5);
    this.w = this.cv.width = Math.round(this.cv.clientWidth * k) || 1280;
    this.h = this.cv.height = Math.round(this.cv.clientHeight * k) || 720;
    this.u = Math.min(this.w / 100, this.h / 56.25);
    this.frost = frost(this.w, this.h, this.u);
    this.backs = {};
    this.setWord(this.word, this.isCold, true);
  }

  setWord(word, cold, force) {
    if (!force && word === this.word && cold === this.isCold) return;
    this.word = word; this.isCold = cold;
    this.backs[cold ? 'cold' : 'warm'] = knit(this.w, this.h, this.u, { cold, word });
    this.backs[cold ? 'warm' : 'cold'] ||= knit(this.w, this.h, this.u, { cold: !cold, word });
  }

  setPhase(phase) { this.phase = phase; }

  // alive: кто сейчас стоит в шаре
  setPlayers(list) {
    const keep = new Set(list.map((p) => p.num));
    for (const [num, it] of this.items) if (!keep.has(num)) { this.items.delete(num); if (it.x !== undefined && this.phase !== 'lobby') this.eject(it); }
    for (const p of list) {
      const it = this.items.get(p.num);
      if (it) Object.assign(it, { name: p.name, pr: p.pr });
      else this.items.set(p.num, { num: p.num, name: p.name, pr: p.pr, shake: 0, to: 0, ph: rnd(0, 6.28), drop: calm ? 0 : 1 });
    }
    this.layout();
  }

  setShakes(pairs) {
    for (const it of this.items.values()) it.to = 0;
    for (const [num, s] of pairs) { const it = this.items.get(num); if (it) it.to = s / 100; }
  }

  // Расставляем рядами на снегу. Чем меньше осталось, тем крупнее каждый.
  layout() {
    const list = [...this.items.values()].sort((a, b) => ((a.num * 37) % 101) - ((b.num * 37) % 101) || a.num - b.num);
    const n = list.length;
    if (!n) return;
    let H = 1.02;
    let rows;
    for (; H > 0.1; H *= 0.95) {
      rows = [];
      let left = n;
      const top = Math.max(-0.02, H - 0.72); // верхушки заднего ряда не касаются стекла
      const step = Math.max(0.085, H * 0.33);
      for (let y = 0.66; y >= top - 1e-6 && left > 0; y -= step) {
        const half = Math.min(Math.sqrt(Math.max(0, 0.9 - y * y)), Math.sqrt(Math.max(0, 0.9 - (y - H * 0.85) ** 2)));
        const fit = Math.floor((half * 2) / (H * 0.47));
        if (fit < 1) continue;
        const take = Math.min(fit, left);
        rows.push({ y, half, take, w: H * 0.47 });
        left -= take;
      }
      if (!left) break;
    }
    let i = 0;
    rows.reverse();
    rows.forEach((r, ri) => {
      const gap = Math.min((r.half * 2) / r.take, r.w * 1.5);
      for (let k = 0; k < r.take && i < n; k++, i++) {
        const it = list[i];
        it.tx = (k - (r.take - 1) / 2) * gap + (ri % 2 && r.take > 2 ? gap * 0.12 : 0);
        it.ty = r.y; it.tH = H;
      }
    });
  }

  eject(it) {
    this.falls.push({ ...it, vx: (it.x < 0 ? -1 : 1) * rnd(0.35, 1.1) + it.x * 0.5, vy: -rnd(1.5, 2.4), rot: 0, vr: rnd(-6, 6), t: rnd(-0.5, 0) });
  }

  makeIce() {
    const c = document.createElement('canvas');
    c.width = 200; c.height = 300;
    const g = c.getContext('2d');
    const f = g.createLinearGradient(0, 0, 200, 300);
    f.addColorStop(0, 'rgba(225,248,255,.72)'); f.addColorStop(0.45, 'rgba(150,215,245,.38)'); f.addColorStop(1, 'rgba(90,170,220,.6)');
    g.fillStyle = f; g.beginPath(); g.roundRect(6, 6, 188, 288, 26); g.fill();
    g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
    g.lineWidth = 10; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,.75)';
    g.beginPath(); g.moveTo(34, 90); g.lineTo(34, 44); g.lineTo(62, 34); g.stroke();
    g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.6)';
    g.beginPath(); g.moveTo(150, 250); g.lineTo(120, 215); g.lineTo(140, 190); g.moveTo(120, 215); g.lineTo(92, 226); g.stroke();
    return c;
  }

  draw(dt) {
    const { g, w, h, u } = this;
    this.cold = damp(this.cold, this.isCold ? 1 : 0, 9, dt);
    g.globalAlpha = 1;
    g.drawImage(this.backs.warm, 0, 0);
    if (this.cold > 0.01) { g.globalAlpha = this.cold; g.drawImage(this.backs.cold, 0, 0); g.globalAlpha = 1; }

    const lobby = this.phase === 'lobby';
    this.cx = damp(this.cx ?? w * 0.79, lobby ? w * 0.79 : w / 2, 5, dt);
    this.R = damp(this.R ?? u * 13.8, lobby ? u * 13.8 : u * 17, 5, dt);
    this.cy = damp(this.cy ?? u * 29.4, lobby ? u * 29.4 : u * 32, 5, dt);
    const { cx, R } = this;
    const jig = calm || this.isCold ? 0 : this.energy * u * 0.25;
    const x0 = cx + rnd(-jig, jig);
    const cy = this.cy + rnd(-jig, jig);

    let sum = 0;
    for (const it of this.items.values()) { it.shake = damp(it.shake, this.isCold ? 0 : it.to, this.isCold ? 30 : 10, dt); sum += it.shake; }
    this.energy = damp(this.energy, this.items.size ? Math.min(1, (sum / this.items.size) * 1.4) : 0, 4, dt);

    this.drawBase(x0, cy, R);
    // стекло и небо внутри
    g.save();
    g.beginPath(); g.arc(x0, cy, R, 0, 7); g.clip();
    const sky = g.createLinearGradient(0, cy - R, 0, cy + R);
    sky.addColorStop(0, '#16456f'); sky.addColorStop(0.55, '#5fb0d6'); sky.addColorStop(1, '#dff3fb');
    g.fillStyle = sky; g.fillRect(x0 - R, cy - R, R * 2, R * 2);
    this.drawFirs(x0, cy, R);
    g.fillStyle = '#f6fcff';
    g.beginPath(); g.ellipse(x0, cy + R * 1.02, R * 1.3, R * 1.08, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(120,180,210,.18)';
    g.beginPath(); g.ellipse(x0, cy + R * 1.1, R * 1.1, R * 0.8, 0, 0, 7); g.fill();
    this.drawItems(x0, cy, R, dt);
    this.drawFlakes(x0, cy, R, dt);
    g.restore();
    this.drawGlass(x0, cy, R);
    this.drawNames(x0, cy, R);
    this.drawFalls(x0, cy, R, dt);
    if (this.cold > 0.01) { g.globalAlpha = this.cold; g.drawImage(this.frost, 0, 0); g.globalAlpha = 1; }
    this.drawBits(dt);
  }

  drawBase(x, cy, R) {
    const { g } = this;
    g.fillStyle = 'rgba(40,0,10,.35)';
    g.beginPath(); g.ellipse(x, cy + R * 1.36, R * 1.0, R * 0.1, 0, 0, 7); g.fill();
    const wood = g.createLinearGradient(x - R, 0, x + R, 0);
    wood.addColorStop(0, '#8d5a1c'); wood.addColorStop(0.25, '#f2c566'); wood.addColorStop(0.6, '#d89a34'); wood.addColorStop(1, '#7a4a14');
    g.fillStyle = wood;
    g.beginPath(); g.moveTo(x - R * 0.68, cy + R * 0.74); g.lineTo(x + R * 0.68, cy + R * 0.74);
    g.lineTo(x + R * 0.86, cy + R * 1.33); g.quadraticCurveTo(x, cy + R * 1.45, x - R * 0.86, cy + R * 1.33); g.fill();
    // табличка с логотипом
    const pw = R * 0.98; const ph = R * 0.27; const py = cy + R * 1.05;
    g.fillStyle = '#fff6e6'; g.strokeStyle = '#9a6a1e'; g.lineWidth = R * 0.012;
    g.beginPath(); g.roundRect(x - pw / 2, py, pw, ph, ph * 0.2); g.fill(); g.stroke();
    if (this.logo.complete && this.logo.naturalWidth) { const lw = pw * 0.8; g.drawImage(this.logo, x - lw / 2, py + ph / 2 - lw * 0.1, lw, lw * 0.2); }
  }

  drawFirs(x, cy, R) {
    const { g } = this;
    [[-0.78, 0.55], [-0.5, 0.75], [-0.2, 0.5], [0.16, 0.62], [0.48, 0.8], [0.8, 0.52]].forEach(([fx, s], i) => {
      const y = cy + R * 0.14; const H = R * s * 0.95;
      g.fillStyle = i % 2 ? '#2b7a78' : '#2f8a7c';
      for (let k = 0; k < 3; k++) {
        const top = y - H + k * H * 0.27; const ww = H * (0.17 + k * 0.08);
        g.beginPath(); g.moveTo(x + fx * R, top); g.lineTo(x + fx * R + ww, top + H * 0.46); g.lineTo(x + fx * R - ww, top + H * 0.46); g.fill();
      }
    });
  }

  sprite(pr, h) {
    const m = this.mips[pr];
    return m[LEVELS.find((l) => l >= h) || 720] || null;
  }

  drawItems(x0, cy, R, dt) {
    const { g } = this;
    const list = [...this.items.values()].sort((a, b) => (a.ty ?? 0) - (b.ty ?? 0));
    for (const it of list) {
      if (it.tx === undefined) continue;
      it.x = damp(it.x ?? it.tx, it.tx, 5, dt);
      it.y = damp(it.y ?? it.ty, it.ty, 5, dt);
      it.H = damp(it.H ?? it.tH, it.tH, 5, dt);
      it.drop = Math.max(0, it.drop - dt * 2.4);
      if (!this.isCold) it.ph += dt * (4 + it.shake * 9);
      const p = PRODUCTS[it.pr];
      // широкие и баночки ниже ростом, чтобы не давили соседей
      const hh = it.H * R * Math.min(1, 0.42 / p.ratio);
      const ww = hh * p.ratio;
      const x = x0 + it.x * R;
      const y = cy + it.y * R;
      const hop = calm ? 0 : Math.abs(Math.sin(it.ph)) * it.shake * hh * 0.28;
      const tilt = calm ? 0 : Math.sin(it.ph) * it.shake * 0.38;
      g.fillStyle = 'rgba(40,90,130,.28)';
      g.beginPath(); g.ellipse(x, y, ww * 0.62, Math.max(1.5, hh * 0.05), 0, 0, 7); g.fill();
      const s = this.sprite(it.pr, hh);
      g.save();
      g.translate(x, y - hop - it.drop * it.drop * R * 1.6);
      g.rotate(tilt);
      if (s) g.drawImage(s, -ww / 2, -hh, ww, hh);
      if (this.phase === 'results') this.hat(0, -hh * 0.985, Math.min(ww * 0.95, hh * 0.3));
      g.restore();
      if (this.cold > 0.05) {
        g.globalAlpha = this.cold;
        g.drawImage(this.ice, x - ww * 0.68, y - hh * 1.07, ww * 1.36, hh * 1.13);
        g.globalAlpha = 1;
      }
    }
  }

  // колпак победителя
  hat(x, y, w) {
    const { g } = this;
    g.fillStyle = '#d3203a';
    g.beginPath(); g.moveTo(x - w * 0.52, y); g.quadraticCurveTo(x - w * 0.3, y - w * 0.95, x + w * 0.25, y - w * 0.92);
    g.quadraticCurveTo(x + w * 0.75, y - w * 0.8, x + w * 0.82, y - w * 0.28); g.quadraticCurveTo(x + w * 0.55, y - w * 0.55, x + w * 0.42, y - w * 0.5); g.lineTo(x + w * 0.52, y); g.fill();
    g.fillStyle = '#fff'; g.strokeStyle = '#d5e4ec'; g.lineWidth = w * 0.02;
    g.beginPath(); g.roundRect(x - w * 0.62, y - w * 0.1, w * 1.24, w * 0.27, w * 0.13); g.fill(); g.stroke();
    g.beginPath(); g.arc(x + w * 0.83, y - w * 0.2, w * 0.14, 0, 7); g.fill(); g.stroke();
  }

  drawFlakes(x0, cy, R, dt) {
    const { g } = this;
    // На «замри» метель повисает в воздухе вместе со всеми.
    const v = this.isCold || calm ? 0 : 1;
    g.fillStyle = '#fff';
    for (const f of this.flakes) {
      f.a += v * dt * f.v * (0.12 + this.energy * 3.4);
      f.p += v * dt * f.v * (0.6 + this.energy * 3);
      const r = f.r * (0.9 + 0.1 * Math.sin(f.p));
      const x = x0 + Math.cos(f.a) * r * R * 0.97;
      const y = cy + (Math.sin(f.a * 0.9 + f.p * 0.35) * r * 0.95 + (1 - this.energy) * 0.05) * R;
      g.globalAlpha = 0.9;
      g.beginPath(); g.arc(x, y, R * 0.008 * f.s, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  drawGlass(x, y, R) {
    const { g } = this;
    const rim = g.createRadialGradient(x, y, R * 0.78, x, y, R);
    rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(225,245,255,.6)');
    g.fillStyle = rim; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
    g.lineWidth = R * 0.014; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
    g.lineCap = 'round'; g.lineWidth = R * 0.05; g.strokeStyle = 'rgba(255,255,255,.6)';
    g.beginPath(); g.arc(x, y, R * 0.88, 3.55, 4.25); g.stroke();
    g.beginPath(); g.arc(x, y, R * 0.88, 4.38, 4.46); g.stroke();
  }

  tag(text, x, y, size) {
    const { g } = this;
    g.font = `900 ${size}px Nunito, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width + size * 0.9;
    g.fillStyle = '#fff6e6'; g.strokeStyle = '#8f1127'; g.lineWidth = Math.max(1.5, size * 0.08);
    g.beginPath(); g.roundRect(x - w / 2, y - size * 0.72, w, size * 1.44, size * 0.4); g.fill(); g.stroke();
    g.fillStyle = '#4b0d18'; g.fillText(text, x, y + size * 0.06);
  }

  // Имена видны, когда в шаре уже просторно.
  drawNames(x0, cy, R) {
    const n = this.items.size;
    if (!n || n > (this.phase === 'lobby' ? 8 : 20) || this.phase === 'results') return;
    const size = this.u * (n > 12 ? 1.05 : n > 6 ? 1.3 : 1.6);
    const placed = [];
    for (const it of this.items.values()) {
      if (it.x === undefined) continue;
      const x = x0 + it.x * R;
      let y = cy + it.y * R + size * 0.95;
      this.g.font = `900 ${size}px Nunito, sans-serif`;
      const w = this.g.measureText(it.name).width + size;
      for (let k = 0; k < 8 && placed.some((p) => Math.abs(p.y - y) < size * 1.5 && Math.abs(p.x - x) < (p.w + w) / 2); k++) y += size * 0.75;
      placed.push({ x, y, w });
      this.tag(it.name, x, y, size);
    }
  }

  drawFalls(x0, cy, R, dt) {
    const { g } = this;
    for (const f of this.falls) {
      f.t += dt;
      if (f.t > 0) { f.vy += 4.2 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.vr * dt; }
      const p = PRODUCTS[f.pr];
      const hh = Math.max(f.H * R, this.u * 4) * Math.min(1, 0.42 / p.ratio);
      const ww = hh * p.ratio;
      const s = this.sprite(f.pr, hh);
      const x = x0 + f.x * R; const y = cy + f.y * R;
      if (s) { g.save(); g.translate(x, y - hh / 2); g.rotate(f.rot); g.drawImage(s, -ww / 2, -hh / 2, ww, hh); g.restore(); }
      f.gone = y > this.h + hh * 2;
      if (f.t > 0 && this.falls.length <= 8 && y < this.h) this.tag(f.name, x, y + this.u * 1.4, this.u * 1.5);
    }
    if (this.falls.length) this.falls = this.falls.filter((f) => !f.gone);
  }

  party() {
    if (calm) return;
    const colors = ['#fff1de', '#f4b740', '#0f5a43', '#ffffff', '#ff8fa3', '#8fd3f0'];
    this.bits = Array.from({ length: 260 }, (_, i) => ({ x: rnd(0, this.w), y: -rnd(0, this.h * 1.2), v: rnd(0.14, 0.32), r: rnd(0, 6), vr: rnd(-4, 4), c: colors[i % 6] }));
  }

  drawBits(dt) {
    const { g, u } = this;
    for (const b of this.bits) {
      b.y += b.v * this.h * dt; b.r += b.vr * dt;
      g.save(); g.translate(b.x + Math.sin(b.r) * u, b.y); g.rotate(b.r); g.scale(1, Math.sin(b.r * 1.6));
      g.fillStyle = b.c; g.fillRect(-u * 0.5, -u * 0.3, u, u * 0.6); g.restore();
    }
    if (this.bits.length) this.bits = this.bits.filter((b) => b.y < this.h + 30);
  }
}
