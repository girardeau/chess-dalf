// Étalonne la « personnalité » : fait jouer les 12 styles entre eux à plusieurs niveaux, mesure leurs habitudes,
// puis écrit les repères utilisés par la fiche du joueur (public/assets/personality-base.js).
// node tools/personality.mjs play 60 parties.jsonl   (parties par style et par niveau, une dizaine de minutes)
// node tools/personality.mjs fit parties.jsonl       (écrit les repères)
// node tools/personality.mjs test parties.jsonl      (repères tirés d'une moitié des parties, styles devinés sur l'autre)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { Engine, Chess, chooseMove, thinkTime, wantsResign, STYLES } from '../public/assets/bot.js';

const LEVELS = [500, 900, 1300, 1700, 2200], names = Object.keys(STYLES), [mode, a1, a2] = process.argv.slice(2);
const here = p => fileURLToPath(new URL(p, import.meta.url));

async function engine() {
  const p = spawn(process.execPath, [here('../public/assets/engine/stockfish-19-lite-single.js')]), e = new Engine(s => p.stdin.write(s + '\n'));
  createInterface({input: p.stdout}).on('line', l => e.onLine(l)); await e.init(); e.kill = () => p.kill(); return e;
}
async function game(e, elo, style) {
  const c = new Chess(), clock = {w: 600000, b: 600000}, evals = {w: [], b: []}, list = []; let result = .5;
  c.history = o => o?.verbose ? list.slice(-1) : list.map(m => m.san); // l'historique détaillé de chess.js rejoue toute la partie à chaque appel
  while (!c.isGameOver() && list.length < 240) {
    const t = c.turn(), prev = list.at(-1);
    const choice = await chooseMove({engine: e, chess: c, strength: elo, style: style[t], lowTime: clock[t] < 30000});
    if (!choice.book) evals[t].push(choice.top);
    if (wantsResign(evals[t], elo)) { result = t === 'w' ? 0 : 1; break; }
    clock[t] -= thinkTime({remaining: clock[t], ply: list.length, style: style[t], choice, recapture: prev?.captured && choice.move.to === prev.to});
    if (clock[t] <= 0) { clock[t] = 0; result = t === 'w' ? 0 : 1; break; }
    list.push(c.move(choice.move.san));
  }
  if (c.isCheckmate()) result = c.turn() === 'w' ? 0 : 1;
  return {elo, w: style.w, b: style.b, result, wclock: Math.round(clock.w), bclock: Math.round(clock.b), moves: list.map(m => m.from + m.to + (m.promotion || '')).join(' ')};
}

// Un processus par cœur : l'essentiel du calcul est dans ce script, pas dans Stockfish.
if (mode === 'play') {
  const cores = availableParallelism(), child = k => new Promise(r => spawn(process.execPath, [here('personality.mjs'), 'part', a1, a2, k, cores], {stdio: 'inherit'}).on('exit', r));
  await Promise.all(Array.from({length: cores}, (_, k) => child(k))); process.exit(0);
}
if (mode === 'part') {
  const [k, cores] = process.argv.slice(5).map(Number), jobs = [];
  for (let i = 0; i < +a1 / 2; i++) for (const elo of LEVELS) names.forEach((w, j) => jobs.push([elo, {w, b: names[(j + i * 5 + LEVELS.indexOf(elo)) % names.length]}])); // chaque style joue autant avec chaque couleur
  const e = await engine(); for (let i = k; i < jobs.length; i += cores) appendFileSync(a2, JSON.stringify(await game(e, ...jobs[i])) + '\n');
  e.kill(); process.exit(0);
}

// node tools/personality.mjs phases parties.jsonl  (précision habituelle par phase, sur 20 parties par niveau ; à ajouter après fit)
if (mode === 'phases' && isMainThread) {
  const { analyseGame } = await import('../public/assets/review.js'), all = readFileSync(a1, 'utf8').trim().split('\n').map(l => JSON.parse(l)), sum = LEVELS.map(() => [0, 1, 2].map(() => [0, 0]));
  const jobs = LEVELS.flatMap((elo, i) => all.filter(g => g.elo === elo && g.moves).slice(0, 20).map(g => [i, g]));
  await Promise.all(Array.from({length: availableParallelism()}, async () => { const e = await engine();
    for (let j; (j = jobs.pop());) for (const m of (await analyseGame(j[1].moves.split(' '), {engines: [e], nodes: 40000})).moves) { sum[j[0]][m.phase][0] += m.loss; sum[j[0]][m.phase][1]++; } e.kill(); }));
  const file = here('../public/assets/personality-base.js'), text = readFileSync(file, 'utf8').replace(/export const PHASES[^]*/, '');
  writeFileSync(file, text + `export const PHASES = ${JSON.stringify(LEVELS.map((elo, i) => ({elo, loss: sum[i].map(([a, n]) => +(a / n).toFixed(2))})))};\n`); process.exit(0);
}

const { measure, profile, rate, TRAITS } = await import('../public/assets/personality.js');
const read = lines => lines.map(l => JSON.parse(l)).flatMap(g => ['w', 'b'].map(c => ({elo: g.elo, style: g[c], m: measure({moves: g.moves, color: c, clock: g[c + 'clock']})}))).filter(s => s.m);
if (!isMainThread) { parentPort.postMessage(read(workerData)); process.exit(0); }
const lines = readFileSync(a1, 'utf8').trim().split('\n'), part = Math.ceil(lines.length / availableParallelism());
const sides = (await Promise.all(Array.from({length: Math.ceil(lines.length / part)}, (_, i) => new Promise((ok, no) =>
  new Worker(new URL(import.meta.url), {argv: process.argv.slice(2), workerData: lines.slice(i * part, (i + 1) * part)}).on('message', ok).on('error', no))))).flat();
const avg = (l, f) => l.reduce((s, x) => s + f(x), 0) / l.length, round = v => +v.toPrecision(4);

// Les styles sont décrits par leurs écarts à la moyenne du niveau, mis en commun entre les niveaux : bien moins de bruit.
function fit(data) {
  // Écart d'une partie à la moyenne, ramené au nombre moyen d'occasions (estimateur par quotient).
  const levels = LEVELS.map(elo => { const at = data.filter(s => s.elo === elo).map(s => s.m), mean = TRAITS.map(t => rate(at, t)), per = TRAITS.map(t => avg(at, m => m[t][1]));
    return {elo, mean, sd: TRAITS.map((t, k) => Math.sqrt(avg(at, m => ((m[t][0] - mean[k] * m[t][1]) / per[k]) ** 2)))}; });
  const styles = Object.fromEntries(names.map(st => [st, TRAITS.map((t, k) => round(avg(levels, l => (rate(data.filter(s => s.style === st && s.elo === l.elo).map(s => s.m), t) - l.mean[k]) / l.sd[k])))]));
  return {levels: levels.map(l => ({elo: l.elo, mean: l.mean.map(round), sd: l.sd.map(round)})), styles};
}
if (mode === 'fit') {
  const b = fit(sides); console.log(sides.length, 'camps mesurés');
  writeFileSync(here('../public/assets/personality-base.js'), `// Généré par tools/personality.mjs : ne pas modifier à la main. Ordre des nombres : ${TRAITS.join(', ')}.\nexport const BASE = ${JSON.stringify(b).replace(/\{"elo"|"styles"|"\w+":\[-?\d/g, x => /mean|sd/.test(x) ? x : '\n' + x)};\n`);
}
if (mode === 'test') {
  const even = sides.filter((_, i) => i % 4 < 2), odd = sides.filter((_, i) => i % 4 > 1), b = fit(even);
  for (const n of [5, 10, 15, 30, 60]) {
    let ok = 0, two = 0, all = 0; const miss = {}, conf = [];
    for (const elo of LEVELS) for (const st of names) { const own = odd.filter(s => s.elo === elo && s.style === st); if (own.length < 3) continue;
      for (let r = 0; r < 40; r++) { const g = Array.from({length: n}, () => own[Math.floor(Math.random() * own.length)].m), p = profile(g, b, elo).styles;
        all++; conf.push(p[0].p); if (p[0].id === st) ok++; else miss[st + ' > ' + p[0].id] = (miss[st + ' > ' + p[0].id] || 0) + 1; if (p[0].id === st || p[1].id === st) two++; } }
    console.log(`${n} parties : style exact ${Math.round(100 * ok / all)} %, dans les deux premiers ${Math.round(100 * two / all)} %, confiance moyenne ${Math.round(100 * avg(conf, x => x))} %`, Object.entries(miss).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => k + ' ' + Math.round(100 * v / (all / names.length)) + '%').join(', '));
  }
}
