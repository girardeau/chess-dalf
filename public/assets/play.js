import { Chess, chooseMove, thinkTime, acceptsDraw, wantsResign } from './bot.js';
import { Board } from './board.js';
import { $, el, engine, who, captured, moveList, play, fmt, uci, parse, sound, loadSounds } from './common.js';
const D = JSON.parse($('#data').textContent), me = D.color, opp = me === 'w' ? 'b' : 'w', chess = new Chess();
const csrf = $('meta[name=csrf]').content;
if (D.moves) for (const u of D.moves.split(' ')) chess.move(parse(u));
const clock = {w: D.wclock, b: D.bclock}; let turnAt = 0, over = false, eng, evals = [], started = D.started, tick, gen = 0, drawOffered = -99, warned = false;
const last = () => chess.history({verbose: true}).at(-1), ply = () => chess.history().length;
const left = c => clock[c] - (turnAt && chess.turn() === c ? performance.now() - turnAt : 0);

const board = new Board($('#board'), {
  canMove(s) { if (over || !started) return null; const p = chess.get(s); if (!p || p.color !== me) return null;
    if (chess.turn() === me) return [...new Set(chess.moves({square: s, verbose: true}).map(m => m.to))];
    return preTargets(s); },
  async onMove(from, to) {
    if (over) return;
    if (chess.turn() !== me) { board.setPre({from, to}); return; }
    human(from, to);
  }});
board.flip(me === 'b');
who($('#top'), D.opp); who($('#bot'), D.me);
$('#phead').append(el('small', '', `${D.tournament.name} · ronde ${D.tournament.round} sur ${D.tournament.rounds}`), el('b', '', `${D.opp.styleName}`), el('p', 'mut', D.opp.bio));
refresh(false);

// Cases qu'un précoup peut viser : on fait comme si c'était déjà notre tour.
function preTargets(s) { try { const f = chess.fen().split(' '); f[1] = me; f[3] = '-'; const c = new Chess(f.join(' ')); const t = c.moves({square: s, verbose: true}).map(m => m.to); const p = c.get(s); if (p.type === 'p') { const d = me === 'w' ? 1 : -1; for (const k of [-1, 1]) { const x = String.fromCharCode(s.charCodeAt(0) + k) + (+s[1] + d); if (/^[a-h][1-8]$/.test(x)) t.push(x); } } return [...new Set(t)]; } catch { return []; } }
function refresh(anim = true) { board.sync(chess, last(), anim); captured(chess, opp); moveList(chess.history(), ply() - 1); paint(); }
function paint() { for (const [id, c] of [['#top', opp], ['#bot', me]]) { const n = $(id + ' .clock'), t = left(c); n.textContent = fmt(t); n.classList.toggle('run', started && !over && chess.turn() === c); n.classList.toggle('low', t < 30000); } }
function say(t) { $('#msg').textContent = t; }

let chain = Promise.resolve();
function send(body) {
  const run = async () => { for (let i = 0; ; i++) { let r; try { r = await fetch('/api/partie', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF': csrf}, body: JSON.stringify({id: D.id, ...body})}); } catch { }
    if (r?.ok) return r.json(); if (r && r.status < 500) { const e = await r.json().catch(() => ({})); throw Error(e.error || 'Erreur ' + r.status); }
    if (i > 5) throw Error('Le serveur ne répond pas.'); say('Connexion perdue, nouvelle tentative…'); await new Promise(z => setTimeout(z, 800 * 2 ** i)); } };
  const p = chain.then(run); chain = p.catch(() => {}); return p;
}
const snap = () => ({moves: chess.history({verbose: true}).map(uci).join(' '), wclock: Math.max(0, Math.round(left('w'))), bclock: Math.max(0, Math.round(left('b')))});

async function human(from, to) {
  const legal = chess.moves({square: from, verbose: true}).filter(m => m.to === to); if (!legal.length) { refresh(false); return; }
  let promotion; if (legal[0].promotion) { promotion = await board.promote(to, me); if (!promotion || over) { refresh(false); return; } }
  apply({from, to, promotion}, !board.pcs.classList.contains('noanim'));
}
function apply(m, anim = true) {
  const c = chess.turn(), t = left(c); if (t <= 0) return flag(c);
  clock[c] = t; turnAt = performance.now(); const r = chess.move(m); refresh(anim); say('');
  play(chess.inCheck() ? 'check' : r.captured ? 'capture' : /[kq]/.test(r.flags) ? 'castle' : 'move');
  const e = ended(); if (e) return finish(...e);
  send({action: 'move', ...snap()}).catch(fail);
  if (chess.turn() === opp) bot();
  else if (board.pre) { const p = board.pre; board.setPre(null); const l = chess.moves({square: p.from, verbose: true}).find(x => x.to === p.to); if (l) apply({...p, promotion: l.promotion ? 'q' : undefined}); }
  else if (board.sel) board.select(board.sel);
}
function ended() {
  if (chess.isCheckmate()) return [chess.turn() === 'w' ? 0 : 1, 'mat']; if (chess.isStalemate()) return [.5, 'pat']; if (chess.isThreefoldRepetition()) return [.5, 'répétition'];
  if (chess.isInsufficientMaterial()) return [.5, 'matériel insuffisant']; if (chess.isDrawByFiftyMoves()) return [.5, '50 coups']; return null;
}
async function bot() {
  const g = ++gen, t0 = performance.now(), prev = last();
  try { eng ??= await engine(); } catch { say('Le moteur ne se charge pas. Rechargez la page.'); return; }
  const choice = await chooseMove({engine: eng, chess, strength: D.opp.strength, style: D.opp.style, lowTime: left(opp) < 30000});
  if (over || g !== gen) return; if (!choice.book) evals.push(choice.top);
  const recapture = prev?.captured && choice.move.to === prev.to;
  const wait = thinkTime({remaining: left(opp), ply: ply(), style: D.opp.style, choice, recapture}) - (performance.now() - t0);
  setTimeout(() => { if (over || g !== gen) return; if (wantsResign(evals, D.opp.strength)) return finish(me === 'w' ? 1 : 0, 'abandon'); apply(uci(choice.move)); }, Math.max(0, wait));
}
function flag(c) { clock[c] = 0; const o = c === 'w' ? 'b' : 'w', mat = []; for (const r of chess.board()) for (const p of r) if (p && p.color === o && p.type !== 'k') mat.push(p.type); const cant = !mat.length || (mat.length === 1 && 'nb'.includes(mat[0])); finish(cant ? .5 : c === 'w' ? 0 : 1, cant ? 'matériel insuffisant' : 'temps'); }
function fail(e) { over = true; clearInterval(tick); say(e.message); const b = el('button', 'btn', 'Recharger'); b.onclick = () => location.reload(); $('#msg').append(' ', b); }

async function finish(result, reason) {
  if (over) return; const s = snap(); clock.w = s.wclock; clock.b = s.bclock; over = true; turnAt = 0; gen++; clearInterval(tick); board.setPre(null); board.select(null); paint();
  const mine = me === 'w' ? result : 1 - result, m = $('#modal'), c = el('div', 'dlg ' + (mine === 1 ? 'win' : mine ? 'dr' : 'lose')); c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true');
  play(mine === 1 ? 'win' : mine ? 'draw' : 'lose', .35);
  c.append(el('h2', '', mine === 1 ? 'Victoire !' : mine ? 'Partie nulle' : 'Défaite'), el('p', '', 'Fin de partie : ' + reason), el('p', 'mut', 'Enregistrement…')); m.replaceChildren(c); m.hidden = false;
  try {
    const r = await send({action: 'end', result, reason, ...s}); c.lastChild.remove(); const d = el('div', 'gain'); d.append(el('b', r.delta >= 0 ? 'up' : 'down', (r.delta >= 0 ? '+' : '−') + Math.abs(r.delta)), el('span', '', `${r.elo} Elo`)); c.append(d);
    c.append(el('p', '', r.done ? `Tournoi terminé : ${r.rank === 1 ? '1er' : r.rank + 'e'} sur ${r.players}, score ${r.score} sur ${r.rounds}.` : `Ronde ${r.round} sur ${r.rounds} jouée. Vous êtes ${r.rank === 1 ? '1er' : r.rank + 'e'} sur ${r.players}.`));
    const a = (t, u, k) => { const x = el('a', k, t); x.href = u; c.append(x); return x; }; const f = r.done ? a('Voir le classement final', '/tournoi/' + r.tid, 'btn big') : a('Ronde suivante', '/jouer', 'btn big'); if (!r.done) a('Classement du tournoi', '/tournoi/' + r.tid, 'btn alt'); a(ply() ? 'Analyser la partie' : 'Revoir la partie', '/partie/' + r.gid, 'btn alt'); f.focus();
  } catch (e) { c.lastChild.textContent = e.message; const b = el('button', 'btn', 'Recharger'); b.onclick = () => location.reload(); c.append(b); }
}

function run() { started = true; turnAt = performance.now(); $('#modal').hidden = true; tick = setInterval(() => { paint(); const c = chess.turn(); if (c === me && !warned && left(me) < 30000) { warned = true; play('low'); } if (left(c) <= 0) flag(c); }, 100); const e = ended(); if (e) return finish(...e); if (chess.turn() === opp) bot(); }
loadSounds();
if (D.started) run(); else {
  engine().then(e => eng = e).catch(() => {});
  const m = $('#modal'), c = el('div', 'dlg'), v = el('div', 'versus'), side = p => { const x = el('div', 'pbar'); x.append(el('div', 'who')); who(x, p); return x; }; v.append(side(D.me), el('b', '', 'contre'), side(D.opp));
  const k = new Image(64, 64); k.src = `/assets/pieces/${me}K.svg`; k.alt = ''; const b = el('button', 'btn big', 'Commencer la partie'), later = el('button', 'btn alt', 'Pas encore'); later.onclick = () => { location.href = '/tournoi/' + D.tournament.id; };
  b.onclick = async () => { b.disabled = later.disabled = true; play('start'); try { await send({action: 'start'}); run(); } catch (e) { b.disabled = later.disabled = false; b.textContent = e.message; } };
  c.append(el('small', '', `${D.tournament.name} · ronde ${D.tournament.round} sur ${D.tournament.rounds}`), k, el('h2', '', me === 'w' ? 'Vous avez les Blancs' : 'Vous avez les Noirs'), v, el('p', 'mut', D.opp.bio), el('p', 'mut', '10 minutes chacun. La pendule démarre dès que vous commencez.'), b, later); m.append(c); m.hidden = false; b.focus();
}
$('#flip').onclick = () => { const t = $('#top'), b = $('#bot'); board.flip(); const f = board.flipped !== (me === 'b'); t.style.order = f ? 3 : 0; b.style.order = f ? 0 : 3; };
$('#sound').onclick = () => { sound.on = !sound.on; localStorage.setItem('son', sound.on ? '1' : '0'); lbl(); }; const lbl = () => $('#sound').textContent = sound.on ? '🔊' : '🔇'; lbl();
let arm; $('#resign').onclick = e => { if (over || !started) return; if (arm) { clearTimeout(arm); arm = 0; finish(me === 'w' ? 0 : 1, 'abandon'); } else { e.target.textContent = 'Confirmer ?'; arm = setTimeout(() => { arm = 0; e.target.textContent = '⚑ Abandon'; }, 3000); } };
$('#draw').onclick = () => { if (over || !started) return; if (ply() - drawOffered < 10) return say('Attendez quelques coups avant de proposer à nouveau.'); drawOffered = ply(); say('Nulle proposée…'); const cp = evals.at(-1) ?? 0; setTimeout(() => { if (over) return; acceptsDraw({cp, ply: ply(), style: D.opp.style}) ? finish(.5, 'accord mutuel') : say(`${D.opp.name} refuse la nulle.`); }, 1200 + Math.random() * 1500); };
// Zoom : l'échiquier prend toute la fenêtre, seuls restent les joueurs, les pendules et les boutons. Le choix est gardé pour les parties suivantes.
function zoom(on) { document.body.classList.toggle('focus', on); const b = $('#zoom'); b.textContent = on ? '✕ Quitter le zoom' : '⛶ Zoom échiquier'; b.setAttribute('aria-pressed', on); localStorage.setItem('zoom', on ? '1' : '0'); scrollTo(0, 0); }
$('#zoom').onclick = () => zoom(!document.body.classList.contains('focus')); if (localStorage.getItem('zoom') === '1') zoom(true);
addEventListener('keydown', e => { if (e.key === 'Escape' && $('#modal').hidden && document.body.classList.contains('focus')) zoom(false); });
