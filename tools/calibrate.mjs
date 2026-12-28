// Fait jouer des niveaux entre eux (et contre Stockfish bridé) pour vérifier l'échelle Elo.
// node tools/calibrate.mjs pairs 40 300:500 500:700 …    |   anchor 40 1400 1700 …
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Engine, Chess, chooseMove, STYLES } from '../public/assets/bot.js';
import { OPENINGS } from '../public/assets/openings.js';
for (const o of OPENINGS) { const c = new Chess(); for (const m of o.moves) try { c.move(m); } catch { throw Error(o.name + ' : coup illégal ' + m); } }
const path = fileURLToPath(new URL('../public/assets/engine/stockfish-19-lite-single.js', import.meta.url));
async function mk() { const p = spawn(process.execPath, [path]); const e = new Engine(s => p.stdin.write(s + '\n')); createInterface({input: p.stdout}).on('line', l => e.onLine(l)); await e.init(); e.kill = () => p.kill(); return e; }
const names = Object.keys(STYLES), pick = () => names[Math.floor(Math.random() * names.length)];
async function anchorMove(e, chess, elo) { e.post('setoption name MultiPV value 1'); e.mpv = 1; e.post('setoption name UCI_LimitStrength value true'); e.post('setoption name UCI_Elo value ' + elo); e.post('position fen ' + chess.fen());
  const p = e.until(l => l.startsWith('bestmove')); e.post('go movetime 250'); const u = (await p).split(' ')[1]; e.post('setoption name UCI_LimitStrength value false'); return u; }
async function game(e, e2, w, b) { const c = new Chess(); const st = {w: pick(), b: pick()};
  while (!c.isGameOver() && c.history().length < 240) { const s = c.turn() === 'w' ? w : b;
    if (s.anchor) { const u = await anchorMove(e2, c, s.anchor); c.move({from: u.slice(0,2), to: u.slice(2,4), promotion: u[4]}); }
    else { const r = await chooseMove({engine: e, chess: c, strength: s.elo, style: st[c.turn()]}); c.move(r.move.san); } }
  return c.isCheckmate() ? (c.turn() === 'w' ? 0 : 1) : .5; }
const [mode, n, ...rest] = process.argv.slice(2);
const jobs = rest.map(r => mode === 'pairs' ? r.split(':').map(x => ({elo: +x})) : [{anchor: +r}, {elo: +r}]);
await Promise.all([0,1,2,3].map(async k => { const e = await mk(), e2 = await mk();
  for (let j; (j = jobs.shift());) { let s = 0, d = 0; for (let i = 0; i < +n; i++) { const r = i % 2 ? await game(e, e2, j[1], j[0]) : 1 - await game(e, e2, j[0], j[1]); s += r; d += r === .5; }
    const p = Math.min(.99, Math.max(.01, s / n)); console.log(JSON.stringify(j), 'score du second', s + '/' + n, 'nulles', d, 'écart Elo mesuré', Math.round(-400 * Math.log10(1 / p - 1))); }
  e.kill(); e2.kill(); }));
process.exit(0);
