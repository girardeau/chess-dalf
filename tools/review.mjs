// Fait jouer des bots de même niveau et analyse leurs parties, pour vérifier que précision et classement suivent l'Elo.
// node tools/review.mjs 4 600 1200 1800 2400
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Engine, Chess, chooseMove, STYLES } from '../public/assets/bot.js';
import { analyseGame, KINDS } from '../public/assets/review.js';
const path = fileURLToPath(new URL('../public/assets/engine/stockfish-19-lite-single.js', import.meta.url));
async function mk() { const p = spawn(process.execPath, [path]); const e = new Engine(s => p.stdin.write(s + '\n')); createInterface({input: p.stdout}).on('line', l => e.onLine(l)); await e.init(); return e; }
const names = Object.keys(STYLES), pick = () => names[Math.floor(Math.random() * names.length)];
const [n, ...elos] = process.argv.slice(2).map(Number), engines = await Promise.all([mk(), mk(), mk()]);
for (const elo of elos) {
  const acc = [], count = {}; let plies = 0, t = 0;
  await Promise.all(engines.map(async (e, k) => { for (let g = k; g < n; g += engines.length) {
    const c = new Chess(), st = [pick(), pick()];
    while (!c.isGameOver() && c.history().length < 160) c.move((await chooseMove({engine: e, chess: c, strength: elo, style: st[c.history().length % 2]})).move.san);
    const t0 = performance.now(), r = await analyseGame(c.history({verbose: true}).map(m => m.from + m.to + (m.promotion || '')), {engines: [e], reason: c.isThreefoldRepetition() ? 'répétition' : ''});
    t += performance.now() - t0; acc.push(r.wacc, r.bacc); plies += r.moves.length;
    r.moves.forEach((m, i) => { count[m.k] = (count[m.k] || 0) + 1; if (m.k === 'genie' && process.env.SHOW) console.log('  génie', c.history({verbose: true})[i].before, c.history()[i]); });
  } }));
  acc.sort((a, b) => a - b); const m = acc.reduce((a, b) => a + b) / acc.length;
  console.log(`${elo} Elo : précision moyenne ${m.toFixed(1)} (de ${acc[0]} à ${acc.at(-1)}), ${(t / plies).toFixed(0)} ms par coup. Pour 40 coups : ` + Object.keys(KINDS).map(k => `${k} ${((count[k] || 0) / plies * 40).toFixed(1)}`).join(', '));
}
process.exit(0);
