// Analyse d'une partie : évalue chaque position avec Stockfish, classe les coups et calcule la précision.
// Sans dépendance au navigateur : tools/review.mjs s'en sert aussi sous Node.
import { Chess, phaseOf } from './bot.js';
import { OPENINGS } from './openings.js';

export const VERSION = 1; // à augmenter quand le classement change, avec ANALYSIS_VERSION dans app/analysis.php
export const NODES = 150000; // par position

// clé : [nom, symbole, phrase]
export const KINDS = {
  genie:         ['Coup de génie', '!!', 'est un coup de génie : un sacrifice qui tient'],
  critique:      ['Coup critique', '!', 'est un coup critique, le seul qui préservait la position'],
  meilleur:      ['Meilleur coup', '★', 'est le meilleur coup'],
  excellent:     ['Excellent', '✓', 'est un excellent coup'],
  bon:           ['Bon coup', '+', 'est un bon coup'],
  theorie:       ['Théorie', '≡', 'est un coup de théorie'],
  force:         ['Coup forcé', '→', 'est le seul coup légal'],
  approximation: ['Approximation', '?!', 'est une approximation'],
  erreur:        ['Erreur', '?', 'est une erreur'],
  manque:        ['Occasion manquée', '✕', 'laisse passer une occasion'],
  gaffe:         ['Gaffe', '??', 'est une gaffe'],
};
export const BAD = ['approximation', 'erreur', 'manque', 'gaffe'];

/** Chances de gain en %, formule publiée par Lichess (lichess.org/page/accuracy). */
export const win = cp => 50 + 50 * (2 / (1 + Math.exp(-.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);
const moveAccuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-.04354 * loss) - 3.1669 + 1));

/** Précision de la partie : moyenne pondérée par la tension du moment, tempérée par la moyenne harmonique (méthode Lichess). */
export function accuracy(moves) {
  const w = [win(0), ...moves.map(m => win(m.cp))], size = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const dev = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  return [0, 1].map(side => {
    let sw = 0, swa = 0, inv = 0, n = 0;
    moves.forEach((m, i) => { if (i % 2 !== side) return;
      const end = Math.max(size, i + 2), weight = Math.max(.5, Math.min(12, dev(w.slice(end - size, end)))), a = moveAccuracy(m.loss);
      sw += weight; swa += weight * a; inv += 1 / Math.max(1, a); n++; });
    return n ? Math.round((swa / sw + n / inv) / 2 * 10) / 10 : null;
  });
}

const VAL = {p: 1, n: 3, b: 3, r: 5, q: 9, k: 100};
/** Gain matériel du camp au trait s'il prend sur cette case, reprises comprises. */
function exchange(chess, sq) {
  const takes = chess.moves({verbose: true}).filter(m => m.to === sq && m.captured); if (!takes.length) return 0;
  const m = takes.reduce((a, b) => VAL[b.piece] < VAL[a.piece] ? b : a);
  chess.move(m); const g = VAL[m.captured] - exchange(chess, sq); chess.undo();
  return Math.max(0, g);
}
/** Le coup offre-t-il du matériel ? Une pièce déjà en prise avant le coup ne compte que si c'est elle qui joue. */
function sacrifices(m) {
  const after = new Chess(m.after), won = m.captured ? VAL[m.captured] : 0;
  const offered = [...new Set(after.moves({verbose: true}).filter(x => x.captured && x.captured !== 'p').map(x => x.to))]
    .map(sq => [sq, exchange(after, sq)]).filter(([, g]) => g - won >= 2);
  if (!offered.length) return false;
  if (offered.some(([sq]) => sq === m.to)) return true;
  const f = m.before.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-';
  try { const was = new Chess(f.join(' ')); return offered.some(([sq, g]) => g > exchange(was, sq)); } catch { return false; }
}

const zone = w => w < 35 ? 0 : w > 65 ? 2 : 1; // perdant, équilibré, gagnant
function classify({m, i, prev, before, second, after, loss, best, legal, book, sac}) {
  if (book) return 'theorie';
  if (legal === 1) return 'force';
  if (sac && loss < 2 && after >= 50 && second < 90) return 'genie';
  // Reprendre une pièce ou gagner du matériel laissé en prise ne demande pas de trouvaille.
  const obvious = m.captured && (prev?.m.to === m.to && prev.m.captured || exchange(new Chess(m.before), m.to) >= 2);
  if (best && !obvious && before - second >= 10 && zone(before) > zone(second)) return 'critique';
  if (best) return 'meilleur';
  if (loss < 2) return 'excellent';
  if (loss < 5) return 'bon';
  if (loss < 10) return 'approximation';
  if (prev?.loss >= 10 && after >= 45) return 'manque';
  return loss < 20 ? 'erreur' : 'gaffe';
}

/**
 * ucis : coups de la partie ; engines : un ou plusieurs moteurs, qui se partagent les positions ;
 * reason : motif de fin enregistré ; progress(part) : avancement de 0 à 1 ; stopped() : vrai pour interrompre.
 */
export async function analyseGame(ucis, {engines, reason = '', nodes = NODES, progress = () => {}, stopped = () => false}) {
  const chess = new Chess(); for (const u of ucis) chess.move({from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4]});
  const H = chess.history({verbose: true}), sans = H.map(m => m.san), fens = [new Chess().fen(), ...H.map(m => m.after)];
  const evals = []; let next = 0, done = 0;
  await Promise.all(engines.map(async e => { while (next < fens.length && !stopped()) {
    const i = next++, c = new Chess(fens[i]), n = c.moves().length;
    if (i === H.length && ['pat', 'répétition', 'matériel insuffisant', '50 coups'].includes(reason)) evals[i] = [{cp: 0}];
    else if (!n) evals[i] = [{cp: c.inCheck() ? -3000 : 0}];
    else { evals[i] = await e.search(fens[i], {nodes, multipv: Math.min(2, n)}); if (!evals[i].length) throw Error('Le moteur n\'a pas répondu.'); }
    progress(++done / fens.length);
  } }));
  if (stopped()) return null;
  const moves = []; let prev = null, book = true;
  H.forEach((m, i) => {
    const [top, alt] = evals[i], cpAfter = -evals[i + 1][0].cp, best = top.uci === ucis[i]; // point de vue du joueur au trait
    const before = win(top.cp), after = win(cpAfter), loss = best ? 0 : Math.max(0, before - after);
    book &&= OPENINGS.some(o => o.moves.length > i && o.moves.slice(0, i + 1).every((s, j) => s === sans[j]));
    const c = new Chess(m.before), sac = !book && sacrifices(m), cur = {m, loss};
    const k = classify({m, i, prev, before, second: alt ? win(alt.cp) : 0, after, loss, best, legal: c.moves().length, book, sac});
    moves.push({k, cp: i % 2 ? -cpAfter || 0 : cpAfter || 0, loss: Math.round(loss * 10) / 10, best: top.uci, sac: sac ? 1 : 0, phase: phaseOf(c, i)}); prev = cur;
  });
  const [wacc, bacc] = accuracy(moves);
  return {version: VERSION, wacc, bacc, moves};
}
