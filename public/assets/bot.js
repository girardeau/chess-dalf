// Cerveau des adversaires : Stockfish évalue les coups, ce module décide lequel un humain
// de ce niveau et de ce style jouerait réellement.
import { Chess } from './chess.js';
import { OPENINGS } from './openings.js';

// Poids des traits de style (en « centipions de préférence ») + profil de temps, précision par phase, attitude face à la nulle.
export const STYLES = {
  attaquant:   {capture:4, check:16, toKing:12, kingPawn:9, trade:-12, retreat:-9, time:1.0, phase:[1,.95,1.15], draw:-40},
  positionnel: {capture:-3, check:-4, quiet:8, center:7, trade:0, pawnBreak:3, time:1.1, phase:[.95,1,.95], draw:0},
  defenseur:   {capture:-2, check:-6, castle:16, quiet:7, trade:6, kingPawn:-14, retreat:4, time:1.05, phase:[1,1,.95], draw:35},
  tacticien:   {capture:9, check:13, toKing:5, sacrifice:14, trade:-5, time:1.05, phase:[1.05,.9,1.05], draw:-20},
  gambiteur:   {capture:-2, check:9, toKing:9, sacrifice:26, develop:9, trade:-10, time:.9, phase:[.95,1,1.15], draw:-40},
  finaliste:   {capture:3, trade:22, quiet:3,  time:1.0, phase:[1.05,1.05,.75], draw:10},
  theoricien:  {develop:8, center:8, castle:8, time:.95, phase:[.7,1.05,1.1], draw:0, book:6},
  blitzeur:    {capture:7, check:7, toKing:4, time:.4, phase:[1.1,1.1,1.1], draw:-10},
  createur:    {quiet:3, edge:12, kingPawn:8, sacrifice:9, castle:-8, time:1.0, phase:[1.15,.95,1], draw:-15},
  contreur:    {capture:8, trade:-4, retreat:7, pawnBreak:12, time:1.0, phase:[1.05,.95,1], draw:5},
  calculateur: {quiet:3, sacrifice:4, time:1.75, phase:[.95,.88,1], draw:0},
  universel:   {time:1.0, phase:[1,1,1], draw:0},
};

// Réflexes communs à tous les humains, en plus du style : développer, roquer, prendre, éviter les allers-retours.
const HUMAN = {develop:9, castle:12, center:7, capture:7, check:4, recapture:16, retreat:-6, idle:-12, kingWalk:-6};
const VAL = {p:1, n:3, b:3.1, r:5, q:9, k:0};
const lerp = (tab, x) => { if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [a, b] = tab[i-1], [c, d] = tab[i]; return b + (d - b) * (x - a) / (c - a); }
  return tab[tab.length - 1][1]; };

// Bruit de jugement (cp) et effort de calcul selon l'Elo. Étalonné par tools/calibrate.mjs.
export const NOISE = [[300,340],[600,215],[900,145],[1200,98],[1400,76],[1700,57],[2000,45],[2300,39],[2600,30],[2700,26]];
export const NODES = [[300,1500],[1000,3000],[1600,8000],[2100,20000],[2700,70000]];
const WIDTH = [[300,40],[900,24],[1500,14],[2100,8],[2700,5]];

export const squash = cp => 700 * Math.tanh(cp / 700);
const gumbel = rng => -Math.log(-Math.log(Math.min(.999999, Math.max(1e-9, rng()))));

function features(chess, m, ply, prev) {
  const us = m.color, them = us === 'w' ? 'b' : 'w', f = {};
  const king = chess.findPiece({type:'k', color:them})[0];
  const dist = (a, b) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a[1] - b[1]));
  const file = m.to[0], up = us === 'w' ? m.to[1] - m.from[1] : m.from[1] - m.to[1];
  const attacked = chess.isAttacked(m.to, them);
  if (m.captured) { f.capture = 1; if (attacked && Math.abs(VAL[m.captured] - VAL[m.piece]) < 1) f.trade = 1; } else f.quiet = 1;
  if (/[+#]/.test(m.san)) f.check = 1;
  if (attacked && VAL[m.piece] - VAL[m.captured || 'p'] * (m.captured ? 1 : 0) > 1.5) f.sacrifice = 1;
  if (m.piece !== 'p' && m.piece !== 'k') {
    f.toKing = Math.max(-1, Math.min(1, (dist(m.from, king) - dist(m.to, king)) / 3));
    if (up < 0) f.retreat = 1;
    if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === (us === 'w' ? '1' : '8')) f.develop = 1;
  }
  if (m.piece === 'p') { if ('fgh'.includes(file)) f.kingPawn = 1; if ('cdef'.includes(file) && !m.captured) f.pawnBreak = 1; if ('ah'.includes(file)) f.edge = 1; }
  if ('de'.includes(file) && '45'.includes(m.to[1])) f.center = 1;
  if (prev?.captured && m.to === prev.to) f.recapture = 1;
  if (ply < 24 && (m.piece === 'r' || m.piece === 'q' || m.piece === 'k') && !m.captured) f.idle = 1;
  if (m.san.startsWith('O-O')) { f.castle = 1; f.idle = 0; }
  if (m.piece === 'k' && !f.castle && ply < 60) f.kingWalk = 1;
  return f;
}

export function phaseOf(chess, ply) {
  let mat = 0; for (const r of chess.board()) for (const p of r) if (p && p.type !== 'p') mat += VAL[p.type];
  return mat <= 26 ? 2 : ply < 20 ? 0 : 1;
}

function bookMove(sans, strength, st, style, rng) {
  if (sans.length >= 2 + (strength - 300) / 200 + (st.book || 0) || rng() > .55 + strength / 6000) return null;
  const c = OPENINGS.filter(o => o.moves.length > sans.length && sans.every((s, i) => o.moves[i] === s))
    .map(o => ({m: o.moves[sans.length], w: o.styles.includes(style) ? 5 : /Grob|Orang|berger/.test(o.name) ? .05 : .5}));
  let r = rng() * c.reduce((s, x) => s + x.w, 0);
  for (const x of c) if ((r -= x.w) <= 0) return x.m;
  return null;
}

// engine.search(fen, {nodes, multipv}) -> [{uci, cp}] du meilleur au moins bon.
export async function chooseMove({engine, chess, strength, style, lowTime = false, rng = Math.random}) {
  const st = STYLES[style] || STYLES.universel, sans = chess.history(), ply = sans.length;
  const legal = chess.moves({verbose: true});
  const book = bookMove(sans, strength, st, style, rng);
  if (book) { const m = legal.find(x => x.san === book); if (m) return {move: m, cp: 0, book: true, spread: 0, legal: legal.length}; }
  const lines = await engine.search(chess.fen(), {nodes: Math.round(lerp(NODES, strength)), multipv: Math.min(legal.length, Math.round(lerp(WIDTH, strength)))});
  if (!lines.length) return {move: legal[Math.floor(rng() * legal.length)], cp: 0, legal: legal.length};
  const noise = lerp(NOISE, strength) * st.phase[phaseOf(chess, ply)] * (lowTime ? 1.5 : 1);
  const flair = .55 + noise / 60;
  const prev = chess.history({verbose: true}).at(-1);
  const byUci = new Map(legal.map(m => [m.from + m.to + (m.promotion || ''), m]));
  let best = null, bestV = -1e9;
  for (const l of lines) {
    const m = byUci.get(l.uci); if (!m) continue;
    // Une sous-promotion n'est jamais une étourderie, et un mat en un se voit presque toujours.
    if (m.promotion && m.promotion !== 'q' && l !== lines[0]) continue;
    let v = squash(l.cp) + gumbel(rng) * noise * .78;
    const f = features(chess, m, ply, prev); for (const k in f) v += f[k] * ((st[k] || 0) + (HUMAN[k] || 0)) * flair;
    if (m.san.endsWith('#')) v += 150 + strength / 2;
    if (v > bestV) { bestV = v; best = {move: m, cp: l.cp}; }
  }
  if (!best) best = {move: byUci.get(lines[0].uci) || legal[0], cp: lines[0].cp};
  return {...best, top: lines[0].cp, spread: lines[1] ? lines[0].cp - lines[1].cp : 0, legal: legal.length};
}

// Durée de réflexion en ms, telle que l'adversaire la laisserait paraître.
export function thinkTime({remaining, ply, style, choice, recapture, rng = Math.random}) {
  const st = STYLES[style] || STYLES.universel;
  if (choice.legal === 1) return 300 + rng() * 500;
  if (remaining < 20000) return Math.min(remaining * .06, 250 + rng() * 700);
  if (choice.book || ply < 8) return (500 + rng() * 1800) * st.time;
  let t = remaining / 75 * st.time * Math.exp((rng() + rng() + rng() - 1.5) * 1.1);
  if (recapture) t *= .35;
  if (choice.spread > 250) t *= .6; else if (choice.spread < 25) t *= 1.2;
  return Math.max(400, Math.min(t, 28000, remaining * .15));
}

export function acceptsDraw({cp, ply, style, strength}) {
  if (ply < 30) return false;
  const want = (STYLES[style] || STYLES.universel).draw;
  return cp < -60 + want || (ply > 70 && Math.abs(cp) < 25 + Math.max(0, want));
}
export const wantsResign = (hist, strength) => strength >= 900 && hist.length >= 4 && hist.slice(-4).every(c => c < (strength > 1800 ? -650 : -950));

// --- Pilote UCI générique (Worker du navigateur ou processus Node) ---
export class Engine {
  constructor(post) { this.post = post; this.wait = null; this.queue = Promise.resolve(); }
  onLine(l) {
    if (typeof l !== 'string') return;
    if (this.wait) this.wait(l);
  }
  until(test, each) { return new Promise(res => { this.wait = l => { each && each(l); if (test(l)) { this.wait = null; res(l); } }; }); }
  async init() { const p = this.until(l => l.startsWith('uciok')); this.post('uci'); await p; this.post('setoption name Hash value 16'); await this.ready(); }
  async ready() { const p = this.until(l => l.startsWith('readyok')); this.post('isready'); await p; }
  search(fen, opt) { const r = this.queue.then(() => this._search(fen, opt)); this.queue = r.catch(() => {}); return r; }
  async _search(fen, {nodes, multipv = 1, depth}) {
    if (this.mpv !== multipv) { this.post('setoption name MultiPV value ' + multipv); this.mpv = multipv; }
    this.post('position fen ' + fen);
    const depths = {};
    const p = this.until(l => l.startsWith('bestmove'), l => {
      const m = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+)( \w+bound)?.* pv (\S+)(.*)/.exec(l);
      if (!m || m[5]) return;
      // Évaluation bornée à ±2000 ; au-delà, c'est un mat : ±(3000 - 10 × coups avant le mat).
      const v = +m[4], cp = m[3] === 'cp' ? Math.max(-2000, Math.min(2000, v)) : v > 0 ? Math.max(2010, 3000 - v * 10) : Math.min(-2010, -3000 - v * 10);
      (depths[m[1]] ||= [])[m[2] - 1] = {uci: m[6], cp, pv: (m[6] + m[7]).split(' ')};
    });
    this.post('go ' + (depth ? 'depth ' + depth : 'nodes ' + nodes));
    const end = await p;
    const all = Object.keys(depths).map(Number).sort((a, b) => b - a);
    const full = all.find(d => depths[d].filter(Boolean).length === multipv) ?? all[0];
    const out = (depths[full] || []).filter(Boolean).sort((a, b) => b.cp - a.cp);
    if (!out.length) { const u = end.split(' ')[1]; if (u && u !== '(none)') out.push({uci: u, cp: 0, pv: [u]}); }
    return out;
  }
}
export { Chess };
