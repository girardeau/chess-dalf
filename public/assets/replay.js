import { Chess } from './bot.js';
import { Board } from './board.js';
import { $, el, engine, who, captured, moveList, uci, parse, fmt, fig } from './common.js';
import { KINDS, BAD, win } from './review.js';
import { pool, review, save } from './reviewer.js';
import { refute, explain, NODES } from './refutation.js';
const D = JSON.parse($('#data').textContent), full = new Chess(); if (D.moves) for (const u of D.moves.split(' ')) full.move(parse(u));
const H = full.history({verbose: true}), sans = H.map(m => m.san), opp = D.color === 'w' ? 'b' : 'w'; let cur = H.length - 1, eng, chess;
const board = new Board($('#board'), {canMove: () => null, onMove() {}}); board.flip(D.color === 'b'); who($('#top'), D.opp); who($('#bot'), D.me);
$('#top .clock').textContent = fmt(D[opp + 'clock']); $('#bot .clock').textContent = fmt(D[D.color + 'clock']);
const res = D.result === 1 ? '1-0' : D.result === 0 ? '0-1' : '½-½'; $('#phead').append(el('small', '', `${D.tournament.name} · ronde ${D.tournament.round}`), el('b', '', `${res} · ${D.reason}`));
$('#eval').classList.toggle('flip', D.color === 'b');
async function go(i) {
  leave();
  cur = Math.max(-1, Math.min(H.length - 1, i)); chess = new Chess(cur >= 0 ? H[cur].after : H[0]?.before); board.sync(chess, cur >= 0 ? H[cur] : null); captured(chess, opp); moveList(sans, cur, go, report && (j => badge(report.moves[j].k)));
  report ? comment() : analyse(cur);
}
function evalBar(cp) { const bar = $('#eval'); bar.firstChild.style.height = win(cp) + '%'; bar.lastChild.textContent = score(cp).replace(/^[+−]|mat en /, m => m[1] ? '#' : '').replace('mat', '#'); }
/** Évaluation vue des Blancs : « +1,3 », « −0,4 » ou « mat en 3 ». */
const mateIn = cp => Math.abs(cp) > 2000 ? Math.round((3000 - Math.abs(cp)) / 10) : null;
const score = cp => { const n = mateIn(cp); return n !== null ? (n ? 'mat en ' + n : 'mat') : (cp < 0 ? '−' : '+') + (Math.abs(cp) / 100).toFixed(1).replace('.', ','); };

// Sans analyse enregistrée : évaluation de la position affichée, à la demande.
let want; async function analyse(i) {
  want = i; const c = chess;
  if (c.isGameOver()) { if (!busy) $('#msg').textContent = ''; return evalBar(c.isCheckmate() ? (c.turn() === 'w' ? -3000 : 3000) : 0); }
  if (busy) return;
  eng ??= engine(); const e = await eng; if (want !== i || busy || report) return; const [b] = await e.search(c.fen(), {nodes: 250000}); if (want !== i || !b || busy || report) return;
  evalBar(c.turn() === 'w' ? b.cp : -b.cp);
  const m = c.moves({verbose: true}).find(x => uci(x) === b.uci); $('#msg').textContent = m ? 'Meilleur coup selon Stockfish : ' + fig(m.san) : '';
}

// --- Bilan ---
let report = D.report, busy = false, follow = () => {};
const badge = k => { const b = el('i', 'bdg k-' + k, KINDS[k][1]); b.title = KINDS[k][0]; b.setAttribute('aria-label', KINDS[k][0]); b.setAttribute('role', 'img'); return b; };
const layer = el('div', 'marks'); $('#board').append(layer);
/** Commente le coup affiché : pastille sur sa case, flèche du meilleur coup s'il a été manqué. */
function comment() {
  const msg = $('#msg'); layer.replaceChildren(); follow(); why.hidden = true;
  if (cur < 0) { evalBar(0); msg.textContent = ''; return; }
  const a = report.moves[cur], m = H[cur], was = cur ? report.moves[cur - 1].cp : null; evalBar(a.cp);
  const at = (s, n, off = 0) => { const [x, y] = board.xy(s); n.style.left = (x + off) * 12.5 + '%'; n.style.top = y * 12.5 + '%'; return n; };
  layer.append(at(m.to, badge(a.k)));
  const best = new Chess(m.before).moves({verbose: true}).find(x => uci(x) === a.best), missed = best && a.best !== uci(m) && a.k !== 'theorie';
  if (missed && BAD.includes(a.k)) layer.prepend(arrow(best));
  msg.replaceChildren(badge(a.k), el('span', '', `${fig(m.san)} ${KINDS[a.k][2]}` + (was !== null && was !== a.cp ? ` (${score(was)} → ${score(a.cp)})` : ` (${score(a.cp)})`) + '.' + (missed ? ` Meilleur coup : ${fig(best.san)}.` : '')));
  if (['gaffe', 'erreur'].includes(a.k) && m.color === D.color && !chess.isGameOver()) punish(cur);
}

// --- La suite qui punit une gaffe ---
const why = el('div', 'why'), found = new Map(); why.hidden = true; $('#msg').after(why);
let line = null, step = -1, timer; // variante affichée sur l'échiquier, et coup atteint
async function punish(i) {
  let r = found.get(i); why.hidden = false;
  if (!r) {
    why.replaceChildren(el('span', 'mut', 'Recherche de la punition…'));
    try { eng ??= engine(); const e = await eng, [b] = await e.search(H[i].after, {nodes: NODES}); if (cur !== i) return; const [t] = await e.search(H[i].before, {nodes: NODES}); found.set(i, r = refute(H[i], b, t)); }
    catch (e) { eng = null; if (cur === i) why.replaceChildren(el('span', 'mut', e.message)); return; }
    if (cur !== i || line) return;
  }
  if (!r.line.length) { why.hidden = true; return; }
  const seq = el('div', 'seq'), played = H[i + 1], first = r.line[0], b = el('button', 'btn alt', '▶ Voir la suite');
  r.line.forEach((m, j) => { const n = i + 1 + j, x = el('button', 'mv', fig(m.san)); const w = el('span', 'ply'); if (n % 2 === 0 || !j) w.append(el('span', 'mut', n / 2 + 1 - (n % 2) / 2 + (n % 2 ? '…' : '.'))); x.onclick = () => { stopAuto(); show(r.line, j); }; w.append(x); seq.append(w); });
  why.replaceChildren(el('b', '', explain(r, D.mine ? 'Vous' : D.me.name, fig)), seq);
  if (played) why.append(el('small', 'mut', uci(played) === uci(first) ? `${D.opp.name} a bien joué ${fig(first.san)}.` : `Dans la partie, ${D.opp.name} a joué ${fig(played.san)} à la place.`));
  b.onclick = () => { if (timer) return stopAuto(); if (line && step === line.length - 1) return go(cur); auto(r.line); }; why.append(b); label();
}
function label() { const b = why.querySelector('.btn'); if (b) b.textContent = timer ? '❚❚ Pause' : line && step === line.length - 1 ? '↩ Revenir à la partie' : '▶ Voir la suite'; why.querySelectorAll('.mv').forEach((x, j) => x.classList.toggle('on', !!line && j === step)); }
function show(l, j) { line = l; step = j; layer.replaceChildren(); const c = new Chess(l[j].after); board.sync(c, l[j]); captured(c, opp); label(); }
function stopAuto() { clearInterval(timer); timer = 0; label(); }
function auto(l) { const next = () => { show(l, line ? step + 1 : 0); if (step === l.length - 1) stopAuto(); }; timer = setInterval(next, 1100); next(); $('#board').scrollIntoView({block: 'nearest', behavior: 'smooth'}); }
function leave() { clearInterval(timer); timer = 0; line = null; step = -1; }
/** Pendant une variante, les flèches la parcourent ; reculer avant son premier coup ramène à la partie. */
function move(d) { if (!line) return go(cur + d); stopAuto(); if (step + d < 0) go(cur); else if (step + d < line.length) show(line, step + d); }
const NS = 'http://www.w3.org/2000/svg', svg = (t, a, ...k) => { const e = document.createElementNS(NS, t); for (const x in a) e.setAttribute(x, a[x]); e.append(...k); return e; };
function arrow(best) {
  const [x1, y1] = board.xy(best.from).map(v => v + .5), [x2, y2] = board.xy(best.to).map(v => v + .5), d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / d, uy = (y2 - y1) / d, bx = x2 - ux * .4, by = y2 - uy * .4;
  return svg('svg', {viewBox: '0 0 8 8', class: 'arrow', 'aria-hidden': 'true'}, svg('path', {d: `M${x1 + ux * .3} ${y1 + uy * .3}L${bx} ${by}`, 'stroke-width': .16}), svg('path', {d: `M${x2} ${y2}L${bx - uy * .24} ${by + ux * .24}L${bx + uy * .24} ${by - ux * .24}Z`, class: 'tipf'}));
}
const pct = v => v == null ? '–' : v.toFixed(1).replace('.', ',') + ' %';
function showReport() {
  const box = $('#report'), side = D.color === 'w' ? 0 : 1, acc = [report.wacc, report.bacc], top = el('div', 'accs');
  for (const [s, p, own] of [[side, D.me, true], [1 - side, D.opp, false]]) { const d = el('div'); d.append(el('small', 'mut', own && D.mine ? 'Vous' : p.name), el('b', '', pct(acc[s]))); top.append(d); }
  const t = el('table', 'kinds'), head = el('tr'); head.append(el('th', '', 'Coups'), el('th', 'n', D.mine ? 'Vous' : D.me.name), el('th', 'n', 'Adversaire')); t.append(head);
  for (const k in KINDS) {
    const at = [side, 1 - side].map(s => report.moves.flatMap((m, i) => m.k === k && i % 2 === s ? [i] : [])); if (!at[0].length && !at[1].length) continue;
    const r = el('tr'), n = el('td'); n.append(badge(k), ' ' + KINDS[k][0]); r.append(n);
    at.forEach((l, j) => { const c = el('td', 'n'); if (l.length) { const b = el('button', 'cnt', l.length); b.title = 'Voir le coup suivant de ce type'; b.setAttribute('aria-label', `${KINDS[k][0]}, ${j ? 'adversaire' : D.me.name} : ${l.length}. Voir le suivant`); b.onclick = () => go(l.find(i => i > cur) ?? l[0]); c.append(b); } else c.append(el('span', 'mut', '0')); r.append(c); });
    t.append(r);
  }
  box.replaceChildren(el('small', 'mut', 'Précision de la partie'), top, t); $('#rtabs').hidden = false; tab('report'); chart();
}
function tab(t) { $('#report').hidden = t !== 'report'; $('#moves').hidden = t !== 'moves'; document.querySelectorAll('#rtabs button').forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-pressed', b.dataset.t === t); }); if (t === 'moves' && chess) { const on = $('#moves .on'); if (on) $('#moves').scrollTop = on.offsetTop - $('#moves').clientHeight / 2; } }
document.querySelectorAll('#rtabs button').forEach(b => b.onclick = () => tab(b.dataset.t));

/** Courbe des chances de gain, vue du joueur en bas de l'échiquier. Cliquer mène au coup. */
function chart() {
  const box = $('#evo'), n = H.length, mine = cp => D.color === 'w' ? win(cp) : 100 - win(cp), v = [50, ...report.moves.map(m => mine(m.cp))]; box.hidden = false;
  const draw = () => {
    const W = box.clientWidth, h = 74, X = i => 6 + (W - 12) * (i + 1) / n, Y = p => 6 + (h - 12) * (1 - p / 100), pts = v.map((p, j) => `${X(j - 1).toFixed(1)} ${Y(p).toFixed(1)}`);
    const hair = svg('line', {y1: 0, y2: h, class: 'hair'}), dots = report.moves.flatMap((m, i) => i % 2 === (D.color === 'w' ? 0 : 1) && ['genie', 'critique', 'erreur', 'manque', 'gaffe'].includes(m.k) ? [svg('circle', {cx: X(i), cy: Y(v[i + 1]), r: 4, class: 'k-' + m.k})] : []);
    const tip = el('div', 'tip'); tip.hidden = true;
    const s = svg('svg', {width: W, height: h, role: 'img', 'aria-label': `Chances de gain de ${D.me.name} au fil de la partie`}, svg('path', {d: `M${X(-1)} ${h}L${pts.join('L')}L${X(n - 1)} ${h}Z`, class: 'area'}), svg('line', {x1: 0, x2: W, y1: Y(50), y2: Y(50), class: 'grid'}), svg('path', {d: 'M' + pts.join('L'), class: 'line'}), hair, ...dots);
    const at = e => Math.max(0, Math.min(n - 1, Math.round((e.clientX - s.getBoundingClientRect().left - 6) / (W - 12) * n - 1)));
    const place = i => { hair.setAttribute('x1', X(i)); hair.setAttribute('x2', X(i)); };
    s.onpointermove = e => { const i = at(e); place(i); tip.hidden = false; tip.textContent = `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'} ${fig(sans[i])} : ${Math.round(v[i + 1])} % de chances de gain`; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, X(i) - tip.offsetWidth / 2)) + 'px'; };
    s.onpointerleave = () => { tip.hidden = true; place(cur); }; s.onclick = e => go(at(e));
    box.replaceChildren(s, tip); follow = () => place(cur); follow();
  };
  draw(); addEventListener('resize', draw);
}

async function run() {
  const msg = $('#msg'); busy = true; let engines, r; msg.textContent = 'Analyse de la partie…';
  try {
    engines = await pool(); r = await review(D, engines, {progress: p => { msg.textContent = `Analyse de la partie… ${Math.round(p * 100)} %`; }});
  } catch (e) { busy = false; retry(e.message, run); return; } finally { engines?.forEach(e => e.stop()); }
  busy = false; report = r; showReport(); go(cur); store();
}
const store = () => save(D.id, report).catch(e => retry('Analyse non enregistrée : ' + e.message, () => { go(cur); store(); }));
function retry(text, fn) { const b = el('button', 'btn alt', 'Réessayer'); b.onclick = fn; $('#msg').replaceChildren(el('span', '', text), b); }
const G = {first: () => go(-1), prev: () => move(-1), next: () => move(1), last: () => go(H.length - 1)}; document.querySelectorAll('[data-go]').forEach(b => b.onclick = G[b.dataset.go]);
addEventListener('keydown', e => { const k = {ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last'}[e.key]; if (k) { e.preventDefault(); G[k](); } });
$('#pgn').onclick = async e => { const [w, b] = D.color === 'w' ? [D.me, D.opp] : [D.opp, D.me], h = {Event: D.tournament.name, Round: D.tournament.round, White: w.name, Black: b.name, WhiteElo: w.elo, BlackElo: b.elo, TimeControl: '600', Result: res.replace('½-½', '1/2-1/2')};
  const a = el('a'); a.href = 'data:application/x-chess-pgn;charset=utf-8,' + encodeURIComponent(Object.entries(h).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join('\n') + '\n\n' + sans.map((s, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + s).join(' ') + ' ' + h.Result + '\n'); a.download = `partie-${D.id}.pgn`; a.click(); };
if (report) showReport(); else if (D.mine && H.length) busy = true;
go(H.length - 1); if (busy) run();
