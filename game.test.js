import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, TUNE, PACE } from './game.js';

const DT = 1 / 20;
// act(p, g) → { shake, energy, score, flat } или null, если телефон молчит
function play(ids, act, pace = 'medium', max = 60) {
  const g = new Game();
  g.pace = pace;
  ids.forEach((id) => g.add(id, id));
  g.start();
  for (let t = 0; t < max * 15 && g.phase !== 'results'; t += DT) {
    for (const p of g.alive()) {
      const a = act(p, g);
      if (!a) continue;
      if (g.phase === 'dance') g.onDance(p.id, 1, a.energy ?? 1);
      if (g.phase === 'freeze') g.onFreeze(p.id, g.round, a.score, a.flat);
    }
    g.tick(DT);
  }
  return g;
}
const get = (g, id) => g.players.get(id);

test('побеждает самый неподвижный, места без повторов', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `p${i}`);
  const g = play(ids, (p) => ({ score: 0.1 + p.num * 0.05 }));
  assert.equal(get(g, 'p0').place, 1);
  assert.deepEqual([...g.players.values()].map((p) => p.place).sort((a, b) => a - b), ids.map((_, i) => i + 1));
});
test('дёрнулся: вылетел первым', () => {
  const g = play(['calm', 'ok', 'jerk'], (p) => ({ score: p.id === 'jerk' ? 9 : 0.2 }));
  assert.equal(get(g, 'jerk').place, 3);
  assert.equal(get(g, 'jerk').reason, 'moved');
});
test('не тряс, положил на стол, пропала связь: причины разные', () => {
  const g = new Game();
  for (const id of ['a', 'b', 'lazy', 'table', 'gone', 'c', 'd', 'e']) g.add(id, id);
  g.start(); g.go('dance');
  for (const p of g.alive()) g.onDance(p.id, 1, p.id === 'lazy' ? 0.4 : 1);
  g.go('freeze');
  for (const p of g.alive()) if (p.id !== 'gone') g.onFreeze(p.id, 1, 0.2, p.id === 'table');
  g.judge();
  assert.deepEqual(['lazy', 'table', 'gone', 'a'].map((id) => get(g, id).reason), ['cold', 'flat', 'link', '']);
});
test('если дёрнулись все, лучшие остаются', () => {
  const g = new Game();
  for (let i = 0; i < 100; i++) g.add(`p${i}`, 'x');
  g.start(); g.go('dance');
  for (const p of g.alive()) g.onDance(p.id, 1, 1);
  g.go('freeze');
  for (const p of g.alive()) g.onFreeze(p.id, 1, 10 + p.num);
  g.judge();
  assert.equal(g.alive().length, 40);
  assert.ok(get(g, 'p0').alive);
});
test('200 человек: победитель один, время разумное', () => {
  for (const pace of Object.keys(PACE)) {
    const g = new Game();
    g.pace = pace;
    for (let i = 0; i < 200; i++) g.add(`b${i}`, 'x', { bot: true });
    g.start();
    let t = 0;
    while (g.phase !== 'results' && t < 900) { g.tick(DT); t += DT; }
    assert.equal(g.results().top[0].place, 1);
    assert.equal(g.alive().length, 1);
    console.log(`# ${pace}: ${g.round} раундов, ${(t / 60).toFixed(1)} мин`);
  }
});
test('отчёт за чужой раунд и мусор не считаются', () => {
  const g = new Game();
  g.add('a', 'a'); g.add('b', 'b'); g.start(); g.go('dance'); g.go('freeze');
  g.onFreeze('a', 7, 0.1); g.onFreeze('a', 1, NaN); g.onFreeze('a', 1, '0');
  assert.equal(get(g, 'a').score, null);
});
test('ведущий не может остановить музыку раньше времени; в одиночку не стартует', () => {
  const g = new Game();
  g.add('a', 'a'); assert.equal(g.start(), false);
  g.add('b', 'b'); g.start(); g.go('dance');
  g.tick(1); g.stopMusic(); assert.equal(g.phase, 'dance');
  g.t = TUNE.danceMin; g.danceFor = 99; g.stopMusic(); assert.equal(g.phase, 'freeze');
});
