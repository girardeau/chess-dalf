// Affiche la personnalité du joueur sur sa fiche : style le plus proche, tendances, habitudes marquantes.
import { measure, profile, MIN_GAMES, SOLID_GAMES, MAX_GAMES, MIN_MOVES } from './personality.js';
import { BASE, PHASES } from './personality-base.js';
import { openingName } from './openings.js';

const D = JSON.parse(document.querySelector('#persodata').textContent), body = document.querySelector('#persobody');
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const num = (x, d = 1) => x.toLocaleString('fr-FR', {minimumFractionDigits: d, maximumFractionDigits: d});
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

// Formulations impersonnelles : la fiche peut aussi être lue par un autre joueur.
const PORTRAIT = {
  attaquant: 'Pièces et pions partent vers le roi adverse, les échanges attendront.',
  positionnel: 'Des coups tranquilles, un centre tenu et une pression qui monte lentement.',
  defenseur: 'La sécurité du roi d\'abord, puis une position difficile à percer.',
  tacticien: 'Échecs, captures et menaces : la partie se joue au contact.',
  gambiteur: 'Le matériel passe après l\'activité : des pièces restent volontiers en prise.',
  finaliste: 'Les pièces s\'échangent et la partie se simplifie vers la finale.',
  theoricien: 'Des débuts solides, souvent fidèles à la théorie.',
  blitzeur: 'Des décisions rapides et une avance à la pendule.',
  createur: 'Des débuts hors des sentiers battus et des plans inattendus.',
  contreur: 'Laisse venir, puis réplique au centre et par les captures.',
  calculateur: 'Prend son temps à chaque coup, quitte à voir la pendule fondre.',
  universel: 'Aucune habitude ne domine : un jeu équilibré, difficile à prévoir.',
};
// [côté gauche, côté droit, traits et poids]. Un poids négatif tire vers la gauche.
const AXES = [
  ['Solide', 'Offensif', {toKing: 1, storm: 1, check: 1}],
  ['Garde la tension', 'Échange', {trade: 1}],
  ['Prudent', 'Prend des risques', {offer: 1.5, castle: -1}],
  ['Calme', 'Tactique', {capture: 1, check: 1}],
  ['Improvise', 'Suit la théorie', {book: 1.5, develop: 1, edge: -1}],
  ['Réfléchi', 'Rapide', {pace: -1}],
];
const per40 = word => (v, u) => ` : ${num(v * 40)} ${word} pour 40 coups, contre ${num(u * 40)} en moyenne`;
const taken = (v, u) => ` : ${Math.round(v * 100)} % des occasions, contre ${Math.round(u * 100)} % en moyenne`;
const HABITS = {
  capture: ['Capture souvent', 'Capture peu', taken],
  check: ['Donne beaucoup d\'échecs', 'Donne peu d\'échecs', taken],
  late: ['Va souvent jusqu\'en finale', 'Joue surtout l\'ouverture et le milieu de partie', (v, u) => ` : ${Math.round(v * 100)} % des coups en finale, contre ${Math.round(u * 100)} % en moyenne`],
  toKing: ['Dirige ses pièces vers le roi adverse', 'Garde ses pièces loin du roi adverse'],
  storm: ['Avance volontiers ses pions de l\'aile roi', 'Laisse ses pions de l\'aile roi en place', per40('poussées')],
  trade: ['Échange volontiers les pièces', 'Évite les échanges', taken],
  offer: ['Laisse souvent une pièce en prise, par choix ou par oubli', 'Laisse rarement une pièce en prise', per40('fois')],
  retreat: ['Recule souvent ses pièces', 'Recule rarement ses pièces'],
  edge: ['Joue souvent ses pions du bord', 'Touche peu à ses pions du bord', per40('coups')],
  push: ['Pousse beaucoup ses pions du centre', 'Pousse peu ses pions du centre', per40('poussées')],
  center: ['Occupe le centre', 'Délaisse le centre', per40('coups au centre')],
  develop: ['Sort vite ses cavaliers et ses fous', 'Tarde à sortir ses cavaliers et ses fous', (v, u) => ` : ${num(v)} coups de développement au début, contre ${num(u)} en moyenne`],
  castle: ['Roque tôt', 'Roque tard, ou pas du tout'],
  book: ['Suit longtemps la théorie', 'Quitte vite la théorie', (v, u) => ` : ${num(v)} coups de répertoire par partie, contre ${num(u)} en moyenne`],
  pace: ['Prend son temps', 'Joue vite', (v, u) => ` : environ ${num(Math.exp(v))} s par coup, contre ${num(Math.exp(u))} s en moyenne`],
};

function axis([left, right, weights], z) {
  const keys = Object.keys(weights), v = keys.reduce((s, k) => s + z[k] * weights[k], 0) / keys.reduce((s, k) => s + Math.abs(weights[k]), 0);
  const pos = 50 + 46 * Math.tanh(v / 1.6), row = el('div', 'axis'), track = el('div', 'track'), dot = el('i'), strong = Math.abs(v) > .5;
  dot.style.left = pos + '%'; track.append(dot);
  track.setAttribute('role', 'img'); track.setAttribute('aria-label', Math.abs(v) < .25 ? 'dans la moyenne' : `${Math.abs(v) > 1.2 ? 'nettement' : 'plutôt'} « ${v > 0 ? right : left} »`);
  row.append(el('span', strong && v < 0 ? 'on' : '', left), track, el('span', strong && v > 0 ? 'on' : '', right)); return row;
}
function favourite(games, color) {
  const count = {}; let n = 0;
  for (const g of games) if (g.color === color) { n++; const o = openingName(g.sans); if (o) count[o] = (count[o] || 0) + 1; }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 3 && best[1] >= n / 5 ? `${best[0]} (${best[1]} parties sur ${n})` : null;
}
const PHASE = ['l\'ouverture', 'le milieu de partie', 'la finale'], MIN_REVIEWS = 5;
/** Ce que l'analyse des coups ajoute : phase forte, phase à travailler, justesse des sacrifices. */
function reviewed(games, elo) {
  const own = games.filter(g => g.review), out = []; if (own.length < MIN_REVIEWS) return out;
  const all = own.flatMap(g => g.review), i = Math.max(1, PHASES.findIndex(l => l.elo >= Math.min(elo, PHASES.at(-1).elo))), [a, b] = [PHASES[i - 1], PHASES[i]], t = Math.max(0, Math.min(1, (elo - a.elo) / (b.elo - a.elo)));
  const ph = PHASE.map((name, k) => { const m = all.filter(x => x[0] === k), loss = m.reduce((s, x) => s + x[1], 0) / m.length, usual = a.loss[k] + (b.loss[k] - a.loss[k]) * t; return {name, n: m.length, loss, usual, r: loss / usual}; }).filter(x => x.n >= 40).sort((x, y) => x.r - y.r);
  const say = x => `${x.name}, avec ${num(x.loss)} % de chances de gain perdues par coup, contre ${num(x.usual)} % en moyenne`;
  if (ph.length > 1 && ph.at(-1).r > ph[0].r * 1.2) { out.push(['Phase la plus solide', say(ph[0])]); if (ph.at(-1).r > 1.05) out.push(['Phase à travailler', say(ph.at(-1))]); }
  const sac = all.filter(x => x[2]), cost = sac.filter(x => x[1] >= 10).length;
  if (sac.length >= 3) out.push(['Matériel offert', `${sac.length} fois, dont ${cost || 'aucune'} qui ${cost > 1 ? 'ont' : 'a'} coûté cher`]);
  return out;
}
function waiting(n) {
  const left = MIN_GAMES - n, bar = el('div', 'bar'), i = el('i'); i.style.width = 100 * n / MIN_GAMES + '%'; bar.append(i);
  body.replaceChildren(el('p', '', n ? `Encore ${plural(left, 'partie')} avant de pouvoir dégager un style.` : `Le style se dessinera au bout de ${MIN_GAMES} parties.`), bar,
    el('p', 'mut', `Seules comptent les parties d'au moins ${MIN_MOVES} coups : ${n} sur ${MIN_GAMES} pour l'instant.`));
}
function show(games) {
  const elo = games.reduce((s, g) => s + g.elo, 0) / games.length, p = profile(games, BASE, elo), [a, b] = p.styles, S = D.styles;
  const shared = a.p < .45 && b.p > a.p * .6, sure = games.length >= SOLID_GAMES;
  const head = el('div', 'persohead'), txt = el('div');
  txt.append(el('h3', '', shared ? `${S[a.id][0]} ou ${S[b.id][0].toLowerCase()}` : S[a.id][0]), el('p', '', PORTRAIT[a.id]));
  if (shared) txt.append(el('p', '', PORTRAIT[b.id])); else if (b.p > .15 && b.id !== 'universel') txt.append(el('p', '', `Avec un côté ${S[b.id][0].toLowerCase()}.`));
  txt.append(el('p', 'mut', sure ? `Style le plus proche d'après ${games.length === MAX_GAMES ? 'les ' : ''}${games.length} ${games.length === MAX_GAMES ? 'dernières ' : ''}parties.` : `Première tendance d'après ${games.length} parties, à confirmer à partir de ${SOLID_GAMES}.`));
  head.append(el('span', 'emo', S[a.id][1]), txt);
  const axes = el('div', 'axes'); AXES.forEach(x => axes.append(axis(x, p.z))); axes.append(el('p', 'mut', `Le trait central représente les joueurs fictifs du même niveau (${Math.round(elo / 50) * 50} Elo).`));
  const facts = el('ul', 'plain'), marked = Object.keys(HABITS).map(k => [k, p.z[k]]).filter(([, z]) => Math.abs(z) > .8).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 4);
  for (const [k, z] of marked) { const [hi, lo, detail] = HABITS[k], li = el('li'); li.append(el('b', '', z > 0 ? hi : lo), (detail ? detail(p.mean[k], p.usual[k]) : '') + '.'); facts.append(li); }
  for (const [c, l] of [['w', 'Blancs'], ['b', 'Noirs']]) { const f = favourite(games, c); if (f) { const li = el('li'); li.append(el('b', '', `Avec les ${l}`), ' : ' + f + '.'); facts.append(li); } }
  const extra = el('ul', 'plain'), done = games.filter(g => g.review).length; for (const [k, v] of reviewed(games, elo)) { const li = el('li'); li.append(el('b', '', k), ` : ${v}.`); extra.append(li); }
  const cols = el('div', 'persocols'), side = el('div'); side.append(head); if (facts.children.length) side.append(el('h4', '', 'Habitudes marquantes'), facts); if (extra.children.length) side.append(el('h4', '', `D'après les ${done} parties analysées`), extra);
  else if (done < MIN_REVIEWS) side.append(el('p', 'mut', `Analysez au moins ${MIN_REVIEWS} parties pour connaître les phases de jeu fortes et faibles.`));
  cols.append(side, axes);
  body.replaceChildren(cols);
  const chip = document.querySelector('#stylechip'); if (chip && !shared) { chip.textContent = `${S[a.id][1]} ${S[a.id][0]}`; chip.hidden = false; }
}

// Une partie à la fois, pour ne pas figer la page.
const games = [];
for (const g of D.games) {
  if (games.length === MAX_GAMES) break;
  try { const m = measure(g); if (m) games.push({...m, color: g.color, review: g.review, elo: g.elo ?? D.elo}); } catch { /* partie illisible : ignorée */ }
  await new Promise(r => setTimeout(r));
}
games.length < MIN_GAMES ? waiting(games.length) : show(games);
