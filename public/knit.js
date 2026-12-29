// Вязаный свитер: каждая «петля» нарисована отдельно, узоры и слова вывязаны по сетке.
const WARM = { r: '#c01f38', c: '#fff1de', g: '#0f5a43', y: '#f4b740', d: '#a3162d', edge: 'rgba(70,0,14,.55)' };
const COLD = { r: '#2f8fc4', c: '#f4fbff', g: '#0d4a78', y: '#bfe9ff', d: '#237db0', edge: 'rgba(0,30,60,.5)' };

const FLAKE = ['......c......', '..c..ccc..c..', '..cc..c..cc..', '...cc.c.cc...', '....ccccc....', '.c...ccc...c.', 'ccccccccccccc', '.c...ccc...c.', '....ccccc....', '...cc.c.cc...', '..cc..c..cc..', '..c..ccc..c..', '......c......'];
const FIR = ['.....y.....', '.....g.....', '....ggg....', '...ggggg...', '....ggg....', '...ggggg...', '..ggcgggg..', '...ggggg...', '..gggggcg..', '.ggcgggggg.', 'ggggggcgggg', '.....d.....', '.....d.....'];
// лепестки NAOS
const PETAL = ['ccc.....ccc', 'ccccc.ccccc', '.ccccccccc.', '.cccc.cccc.', '..cc.y.cc..', '.....y.....', '..cc.y.cc..', '.cccc.cccc.', '.ccccccccc.', 'ccccc.ccccc', 'ccc.....ccc'];

function stitch(color, edge, w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w) + 2; c.height = Math.ceil(h * 1.75) + 2;
  const g = c.getContext('2d');
  for (const s of [-1, 1]) {
    g.save();
    g.translate(c.width / 2 + s * w * 0.24, c.height / 2);
    g.rotate(s * 0.42);
    g.beginPath(); g.ellipse(0, 0, w * 0.25, h * 0.84, 0, 0, 7);
    g.fillStyle = color; g.fill();
    const sh = g.createLinearGradient(-w * 0.25, 0, w * 0.25, 0);
    sh.addColorStop(0, 'rgba(255,255,255,.22)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.22)');
    g.fillStyle = sh; g.fill();
    g.lineWidth = Math.max(0.6, w * 0.06); g.strokeStyle = edge; g.stroke();
    g.restore();
  }
  return c;
}

export function knit(w, h, u, { cold = false, word = '', cx = 0.5 } = {}) {
  const P = cold ? COLD : WARM;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const g = out.getContext('2d');
  g.fillStyle = P.d; g.fillRect(0, 0, w, h);
  const sw = u * 0.62;
  const sh = sw * 0.8;
  const cols = Math.ceil(w / sw) + 1;
  const rows = Math.ceil(h / sh) + 1;
  const grid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => ((r % 10 === 4 && c % 10 === 2) || (r % 10 === 9 && c % 10 === 7) ? 'c' : 'r')));
  const put = (m, r0, c0) => m.forEach((line, r) => [...line].forEach((ch, c) => { if (ch !== '.' && grid[r0 + r]?.[c0 + c]) grid[r0 + r][c0 + c] = ch; }));
  const clear = (a, b) => { for (let r = Math.max(0, a); r < Math.min(rows, b); r++) grid[r].fill('r'); };
  const zig = (r0, ch, flip) => { for (let c = 0; c < cols; c++) { const k = c % 6; const d = k < 3 ? k : 6 - k; if (grid[r0 + (flip ? 3 - d : d)]) grid[r0 + (flip ? 3 - d : d)][c] = ch; } };

  // нижний узор: ёлки, снежинки и лепестки
  const b = rows - 22;
  clear(b - 2, rows);
  for (let c = 0; c < cols; c++) { grid[b - 1][c] = 'c'; if (c % 2) grid[b][c] = 'c'; }
  [FIR, FLAKE, FIR, PETAL].forEach((m, i) => { for (let c = 2 + i * 15; c < cols; c += 60) put(m, b + 3 + Math.floor((13 - m.length) / 2), c); });
  zig(rows - 5, 'y', false);

  // верх: зигзаг и слово
  clear(0, 25);
  zig(0, 'y', true);
  for (let c = 0; c < cols; c++) grid[24][c] = c % 3 ? 'c' : 'g';
  if (word) {
    const size = 17;
    const t = document.createElement('canvas');
    t.width = cols; t.height = 22;
    const x = t.getContext('2d', { willReadFrequently: true });
    let px = size * 1.32;
    // петля шире, чем выше: сжимаем текст по горизонтали, чтобы буквы не расползались
    const set = () => { x.setTransform(0.86, 0, 0, 1, 0, 0); x.font = `900 ${px}px Nunito, sans-serif`; };
    set();
    while (x.measureText(word).width * 0.86 > cols * 0.62) { px -= 0.5; set(); }
    x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = '#fff';
    x.fillText(word, (cols * cx) / 0.86, 11 + px * 0.355);
    const d = x.getImageData(0, 0, cols, 22).data;
    const hit = (r, c) => d[(r * cols + c) * 4 + 3] > 115;
    for (let r = 0; r < 22; r++) for (let c = 0; c < cols; c++) if (r + 3 < 24 && hit(r, c)) grid[r + 2][c] = 'c';
    if (cx === 0.5) {
      const half = Math.ceil((x.measureText(word).width * 0.86) / 2) + 6;
      for (const c0 of [Math.round(cols / 2) - half - 13, Math.round(cols / 2) + half]) put(FLAKE, 6, c0);
    }
  }
  const set = Object.fromEntries(['r', 'c', 'g', 'y', 'd'].map((k) => [k, stitch(P[k], P.edge, sw, sh)]));
  for (let r = rows - 1; r >= 0; r--) for (let c = 0; c < cols; c++) g.drawImage(set[grid[r][c]], c * sw - 1, r * sh - sh * 0.45);
  const v = g.createRadialGradient(w / 2, h * 0.5, h * 0.4, w / 2, h * 0.5, w * 0.65);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, cold ? 'rgba(0,25,60,.45)' : 'rgba(50,0,10,.5)');
  g.fillStyle = v; g.fillRect(0, 0, w, h);
  return out;
}

// Морозный узор: ветки инея растут от краёв экрана.
export function frost(w, h, u) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const haze = g.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, w * 0.62);
  haze.addColorStop(0, 'rgba(235,249,255,0)'); haze.addColorStop(1, 'rgba(235,249,255,.75)');
  g.fillStyle = haze; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineCap = 'round';
  const branch = (x, y, a, len, wide, deep) => {
    const x2 = x + Math.cos(a) * len; const y2 = y + Math.sin(a) * len;
    g.lineWidth = wide; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    if (!deep) return;
    for (let i = 1; i <= 5; i++) {
      const k = i / 5.5;
      for (const s of [-1, 1]) branch(x + (x2 - x) * k, y + (y2 - y) * k, a + s * 1.05, len * (1 - k) * 0.55, wide * 0.6, deep - 1);
    }
  };
  for (let i = 0; i < 46; i++) {
    const side = i % 4; const t = Math.random();
    const [x, y, a] = side === 0 ? [t * w, 0, 1.57] : side === 1 ? [t * w, h, -1.57] : side === 2 ? [0, t * h, 0] : [w, t * h, 3.14];
    branch(x, y, a + (Math.random() - 0.5) * 0.9, u * (4 + Math.random() * 7), u * 0.16, 2);
  }
  return c;
}
