// Свои песни ведущего. Файлы лежат в IndexedDB этого браузера и никуда не отправляются.
// С какой секунды начинать известные нам песни (ключ: длина в секундах). Остальные начинаются
// с самого громкого места, обычно это припев. Ведущий может поправить в окне «Музыка».
const HINTS = { 285: 68, 160: 54, 270: 33, 188: 141 };
const LOUD = 0.13; // к этой громкости (RMS) подтягиваем все песни, чтобы не прыгало между раундами

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('zamri-music', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id', autoIncrement: true });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function db(mode, act) {
  const d = await open();
  try {
    return await new Promise((ok, no) => {
      const tx = d.transaction('songs', mode);
      const r = act(tx.objectStore('songs'));
      tx.oncomplete = () => ok(r?.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  } finally { d.close(); }
}

async function analyse(blob) {
  const probe = new OfflineAudioContext(1, 1, 22050);
  const buf = await probe.decodeAudioData(await blob.arrayBuffer());
  const x = buf.getChannelData(0);
  const step = Math.floor(buf.sampleRate);
  const sec = [];
  for (let i = 0; i + step <= x.length; i += step) { let s = 0; for (let j = i; j < i + step; j += 4) s += x[j] * x[j]; sec.push(s / (step / 4)); }
  const rms = Math.sqrt(sec.reduce((a, b) => a + b, 0) / (sec.length || 1)) || LOUD;
  let start = 0;
  if (buf.duration > 75) {
    let best = -1;
    for (let i = 10; i + 15 < sec.length; i++) { const e = sec.slice(i, i + 15).reduce((a, b) => a + b, 0); if (e > best * 1.02) { best = e; start = i; } }
    start = HINTS[Math.round(buf.duration)] ?? start;
  }
  return { length: buf.duration, volume: Math.min(1, LOUD / rms), start };
}

let playing = null;
let timer;
export const songs = {
  list: [],

  wake(t) {
    t.audio = new Audio(URL.createObjectURL(t.blob));
    t.audio.preload = 'auto';
    t.audio.volume = t.volume;
    t.audio.currentTime = t.start;
    // дошли до конца: снова с припева
    t.audio.onended = () => { t.audio.currentTime = t.start; if (playing === t) t.audio.play().catch(() => {}); };
    return t;
  },
  async load() {
    try { this.list = (await db('readonly', (s) => s.getAll())).map((t) => this.wake(t)); } catch { this.list = []; }
  },
  async add(file) {
    const blob = new Blob([await file.arrayBuffer()], { type: file.type || 'audio/mpeg' });
    const t = { name: file.name.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim(), blob, ...await analyse(blob) };
    try { t.id = await db('readwrite', (s) => s.add(t)); navigator.storage?.persist?.(); } catch { /* приватный режим: песня останется до закрытия вкладки */ }
    this.list.push(this.wake(t));
  },
  save(t) { const { audio, ...plain } = t; void audio; return t.id ? db('readwrite', (s) => s.put(plain)).catch(() => {}) : null; },
  setStart(t, v) {
    t.start = Math.min(Math.max(0, Number.isFinite(v) ? v : 0), Math.max(0, t.length - 5));
    t.audio.currentTime = t.start;
    return this.save(t);
  },
  async remove(t) {
    this.stop();
    URL.revokeObjectURL(t.audio.src);
    this.list = this.list.filter((x) => x !== t);
    if (t.id) await db('readwrite', (s) => s.delete(t.id)).catch(() => {});
  },
  async clear() { for (const t of [...this.list]) await this.remove(t); },

  // Safari разрешает звук только тем плеерам, которые запустили по нажатию.
  unlock() {
    for (const t of this.list) {
      if (t.ok) continue;
      t.ok = true;
      t.audio.muted = true;
      t.audio.play().then(() => { if (playing !== t) t.audio.pause(); }, () => {}).finally(() => { t.audio.muted = false; if (playing !== t) t.audio.currentTime = t.start; });
    }
  },
  play(round) {
    if (!this.list.length) return false;
    playing = this.list[(round - 1) % this.list.length];
    playing.audio.play().catch(() => {});
    return true;
  },
  preview(t) {
    const again = playing === t;
    this.stop();
    if (again) { t.audio.currentTime = t.start; return; }
    playing = t;
    t.audio.currentTime = t.start;
    t.audio.play().catch(() => {});
    timer = setTimeout(() => { this.stop(); t.audio.currentTime = t.start; }, 10e3);
  },
  stop() { clearTimeout(timer); playing?.audio.pause(); playing = null; },
};
