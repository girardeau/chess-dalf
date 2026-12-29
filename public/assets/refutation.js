// Pourquoi un coup est une gaffe : la suite de Stockfish, coupée là où la perte est consommée, et le matériel qu'elle coûte.
import { Chess } from './bot.js';
export const NODES = 400000; // par recherche
const VAL = {p: 1, n: 3, b: 3, r: 5, q: 9}, NAME = {q: ['la dame', 'dames'], r: ['une tour', 'tours'], b: ['un fou', 'fous'], n: ['un cavalier', 'cavaliers'], p: ['un pion', 'pions']}, MAX = 12;
const list = a => { const s = Object.keys(NAME).flatMap(t => { const n = a.filter(x => x === t).length; return n ? [n > 1 ? n + ' ' + NAME[t][1] : NAME[t][0]] : []; }); return s.length > 1 ? s.slice(0, -1).join(', ') + ' et ' + s.at(-1) : s[0]; };
const gain = x => (x.captured ? VAL[x.captured] : 0) + (x.promotion ? VAL[x.promotion] - 1 : 0);

/** Joue la suite pv depuis fen et fait le bilan matériel de color ; before : coup déjà joué à compter dans ce bilan. */
function follow(fen, pv, color, before) {
  const chess = new Chess(fen), all = [];
  for (const u of pv.slice(0, MAX)) { try { all.push(chess.move({from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4]})); } catch { break; } }
  let d = before ? gain(before) : 0; const bal = all.map(x => d += x.color === color ? gain(x) : -gain(x));
  // Une position est stable si aucune prise ne suit : on ne s'arrête pas au milieu d'un échange.
  const calm = all.map((_, i) => i).filter(i => !all[i + 1]?.captured), end = bal[calm.at(-1)] ?? d;
  const upTo = stop => {
    const line = all.slice(0, stop + 1), lost = [], won = before?.captured ? [before.captured] : [];
    for (const x of line) if (x.captured) (x.color === color ? won : lost).push(x.captured);
    // Les échanges à valeur égale s'annulent, cavalier contre fou compris.
    for (const t of [...won]) { const i = lost.findIndex(x => VAL[x] === VAL[t]); if (i >= 0) { lost.splice(i, 1); won.splice(won.indexOf(t), 1); } }
    return {line, lost, won};
  };
  return {all, bal, calm, end, upTo};
}
const mateIn = cp => cp > 2000 ? Math.round((3000 - cp) / 10) : null;

/**
 * m : le coup fautif (chess.js, détaillé) ; reply : {pv, cp} de Stockfish après ce coup ; best : {pv, cp} avant ce coup.
 * line est la suite à montrer. mate : l'adversaire mate en n ; lost et won : pièces perdues et gagnées dans cette suite ;
 * missed : ce que le meilleur coup rapportait, quand la faute est surtout un gain manqué.
 */
export function refute(m, reply, best) {
  const f = follow(m.after, reply.pv, m.color, m), mate = mateIn(reply.cp), material = f.end <= -1;
  const r = {mate, material, ...f.upTo(mate ? f.all.length - 1 : material ? f.calm.find(i => f.bal[i] <= f.end) : f.calm.find(i => i >= 3) ?? f.all.length - 1)};
  r.promo = r.line.find(x => x.promotion && x.color !== m.color)?.promotion;
  if (!mate && !material) {
    const b = follow(m.before, best.pv, m.color), n = mateIn(best.cp);
    if (n) r.missed = {move: b.all[0], mate: n};
    else if (b.end >= 1 && b.end - f.end >= 1) { const {won, lost} = b.upTo(b.calm.find(i => b.bal[i] >= b.end)); if (won.length) r.missed = {move: b.all[0], won, lost}; }
  }
  return r;
}
/** who : « Vous » ou le nom du joueur ; fig : mise en forme d'un coup. */
export function explain(r, who, fig = s => s) {
  const v = who === 'Vous', turns = n => `mat en ${n} coup${n > 1 ? 's' : ''}`, versus = a => a.length ? ` contre ${list(a)}` : '';
  const none = `${who} ne ${v ? 'perdez' : 'perd'} pas de matériel dans cette suite`;
  if (r.mate) return `${who} ${v ? 'êtes' : 'est'} ${turns(r.mate)}.`;
  if (r.material && r.lost.length) return `${who} ${v ? 'perdez' : 'perd'} ${list(r.lost)}${versus(r.won)}` + (r.promo ? ', et un pion adverse est promu' : '') + '.';
  if (r.material && r.promo) return 'Un pion adverse est promu.';
  if (r.missed?.mate) return `${none}, mais ${fig(r.missed.move.san)} menait au ${turns(r.missed.mate)}.`;
  if (r.missed) return `${none}, mais ${fig(r.missed.move.san)} gagnait ${list(r.missed.won)}${versus(r.missed.lost)}.`;
  return none + ' : c\'est la position qui se dégrade.';
}
