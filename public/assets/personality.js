// Personnalité d'un joueur : mesure ses habitudes dans les coups joués, les compare à celles des joueurs fictifs
// du même niveau, et cherche le style le plus proche. Sans affichage : partagé avec tools/personality.mjs.
import { Chess } from './chess.js';
import { OPENINGS } from './openings.js';

export const MIN_GAMES = 5, SOLID_GAMES = 15, MAX_GAMES = 60, MIN_MOVES = 10;
const VAL = {p: 1, n: 3, b: 3, r: 5, q: 9, k: 0};
const dist = (a, b) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a[1] - b[1]));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const START = {w: 'e1', b: 'e8'};

/** Habitudes d'un camp dans une partie {moves, color, clock} : [total, occasions] par trait ; null si la partie est trop courte. */
export function measure({moves, color, clock}) {
  const list = moves ? moves.split(' ') : [];
  if (Math.floor((list.length + (color === 'w' ? 1 : 0)) / 2) < MIN_MOVES) return null;
  const chess = new Chess(), them = color === 'w' ? 'b' : 'w', sans = [], king = {...START};
  const n = {moves: 0, pieces: 0, capture: 0, canCapture: 0, check: 0, canCheck: 0, trade: 0, canTrade: 0, toKing: 0, storm: 0, offer: 0, retreat: 0, edge: 0, push: 0, center: 0, develop: 0, book: 0, late: 0};
  let castle = 0, inBook = true;
  list.forEach((u, ply) => {
    const mine = chess.turn() === color, to = u.slice(2, 4);
    // Échange : prise d'une pièce de même valeur, défendue.
    const even = (piece, sq) => { const c = chess.get(sq); return c && Math.abs(VAL[c.type] - VAL[piece]) < 1 && chess.isAttacked(sq, them); };
    if (mine) {
      const legal = chess.moves(), takes = legal.filter(s => s.includes('x'));
      if (takes.length) n.canCapture++;
      if (legal.some(s => s.endsWith('+'))) n.canCheck++;
      if (takes.some(s => even(/^[KQRBN]/.test(s) ? s[0].toLowerCase() : 'p', /x(..)/.exec(s)[1]))) { n.canTrade++; if (even(chess.get(u.slice(0, 2)).type, to)) n.trade++; }
    }
    const m = chess.move({from: u.slice(0, 2), to, promotion: u[4]});
    if (mine) {
      const up = (color === 'w' ? 1 : -1) * (m.to[1] - m.from[1]);
      n.moves++;
      if (m.captured) n.capture++;
      if (m.san.endsWith('+')) n.check++;
      if (VAL[m.piece] - (m.captured ? VAL[m.captured] : 0) >= 2 && chess.isAttacked(to, them)) n.offer++;
      if (m.piece === 'p') { if (!m.captured) { if ('fgh'.includes(to[0])) n.storm++; if ('cdef'.includes(to[0])) n.push++; } if ('ah'.includes(to[0])) n.edge++; }
      else if (m.piece !== 'k') {
        n.pieces++; n.toKing += clamp((dist(m.from, king[them]) - dist(to, king[them])) / 3, -1, 1);
        if (up < 0) n.retreat++;
        if (ply < 24 && 'nb'.includes(m.piece) && m.from[1] === START[color][1]) n.develop++;
      }
      if ('de'.includes(to[0]) && '45'.includes(to[1])) n.center++;
      if (m.san.startsWith('O-O')) castle = Math.max(0, 1 - ply / 60);
      if (chess.board().flat().reduce((s, p) => s + (p && p.type !== 'p' ? VAL[p.type] : 0), 0) <= 26) n.late++;
    }
    if (m.piece === 'k') king[m.color] = to;
    sans.push(m.san);
    if (inBook) { inBook = OPENINGS.some(o => o.moves.length > ply && sans.every((s, i) => o.moves[i] === s)); if (inBook && mine) n.book++; }
  });
  const N = n.moves, P = n.pieces;
  return {capture: [n.capture, n.canCapture], check: [n.check, n.canCheck], trade: [n.trade, n.canTrade], toKing: [n.toKing, P], storm: [n.storm, N], offer: [n.offer, N], retreat: [n.retreat, P],
    edge: [n.edge, N], push: [n.push, N], center: [n.center, N], late: [n.late, N], develop: [n.develop, 1], castle: [castle, 1], book: [n.book, 1],
    pace: [Math.log(clamp((600000 - (clock ?? 600000)) / 1000 / N, .3, 60)), 1], sans: sans.slice(0, 16)};
}
export const TRAITS = ['capture', 'check', 'trade', 'toKing', 'storm', 'offer', 'retreat', 'edge', 'push', 'center', 'late', 'develop', 'castle', 'book', 'pace'];
/** Fréquence d'un trait sur plusieurs parties : total des coups concernés sur total des occasions. */
export const rate = (games, t) => { let a = 0, b = 0; for (const g of games) { a += g[t][0]; b += g[t][1]; } return b ? a / b : null; };

/** Moyenne et dispersion d'une partie à l'autre au niveau demandé, interpolées entre les niveaux mesurés. */
export function reference(base, elo) {
  const L = base.levels, e = clamp(elo, L[0].elo, L.at(-1).elo); let i = L.findIndex(l => l.elo >= e); if (i < 1) i = 1;
  const a = L[i - 1], b = L[i], t = (e - a.elo) / (b.elo - a.elo), mix = (x, y) => x.map((v, k) => v + (y[k] - v) * t);
  return {mean: mix(a.mean, b.mean), sd: mix(a.sd, b.sd)};
}

// Réglés avec tools/personality.mjs test pour que la confiance annoncée corresponde au taux de réussite. SLACK : un joueur ne colle
// jamais exactement à un style ; COOL : les traits se recoupent, chacun ne vaut donc pas une preuve entière.
const SLACK = .2, COOL = .4;

/** Profil à partir des mesures de plusieurs parties : écarts à la moyenne (en écarts types entre styles) et styles classés. */
export function profile(games, base, elo) {
  const ref = reference(base, elo), n = games.length, ids = Object.keys(base.styles);
  const mean = TRAITS.map((t, k) => rate(games, t) ?? ref.mean[k]), x = mean.map((m, k) => (m - ref.mean[k]) / ref.sd[k]);
  const spread = TRAITS.map((_, k) => ids.reduce((s, i) => s + base.styles[i][k] ** 2, 0) / ids.length);
  // Écart rapproché de zéro quand les parties sont peu nombreuses ou le trait très variable d'une partie à l'autre.
  const z = Object.fromEntries(TRAITS.map((t, k) => [t, x[k] / Math.sqrt(spread[k]) * spread[k] / (spread[k] + 1 / n)]));
  const logp = ids.map(i => -.5 * COOL * TRAITS.reduce((s, _, k) => s + (x[k] - base.styles[i][k]) ** 2 / (1 / n + SLACK * spread[k]), 0));
  const top = Math.max(...logp), sum = logp.reduce((s, l) => s + Math.exp(l - top), 0);
  const styles = ids.map((id, i) => ({id, p: Math.exp(logp[i] - top) / sum})).sort((a, b) => b.p - a.p);
  return {n, z, styles, mean: Object.fromEntries(TRAITS.map((t, k) => [t, mean[k]])), usual: Object.fromEntries(TRAITS.map((t, k) => [t, ref.mean[k]]))};
}
