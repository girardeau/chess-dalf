import { Chess } from './bot.js';
import { Board } from './board.js';
import { $, el, engine, who, captured, moveList, uci, parse, fmt, fig } from './common.js';
const D = JSON.parse($('#data').textContent), full = new Chess(); if (D.moves) for (const u of D.moves.split(' ')) full.move(parse(u));
const H = full.history({verbose: true}), sans = H.map(m => m.san), opp = D.color === 'w' ? 'b' : 'w'; let cur = H.length - 1, eng, chess;
const board = new Board($('#board'), {canMove: () => null, onMove() {}}); board.flip(D.color === 'b'); who($('#top'), D.opp); who($('#bot'), D.me);
$('#top .clock').textContent = fmt(D[opp + 'clock']); $('#bot .clock').textContent = fmt(D[D.color + 'clock']);
const res = D.result === 1 ? '1-0' : D.result === 0 ? '0-1' : '½-½'; $('#phead').append(el('small', '', `${D.tournament.name} · ronde ${D.tournament.round}`), el('b', '', `${res} · ${D.reason}`));
$('#eval').classList.toggle('flip', D.color === 'b');
async function go(i) {
  cur = Math.max(-1, Math.min(H.length - 1, i)); chess = new Chess(cur >= 0 ? H[cur].after : H[0]?.before); board.sync(chess, cur >= 0 ? H[cur] : null); captured(chess, opp); moveList(sans, cur, go); analyse(cur);
}
let want; async function analyse(i) {
  want = i; const c = chess, bar = $('#eval'), show = (p, t) => { bar.firstChild.style.height = p + '%'; bar.lastChild.textContent = t; };
  if (c.isGameOver()) { $('#msg').textContent = ''; return c.isCheckmate() ? show(c.turn() === 'w' ? 0 : 100, '#') : show(50, '0.0'); }
  eng ??= engine(); const e = await eng; if (want !== i) return; const [b] = await e.search(c.fen(), {nodes: 250000}); if (want !== i || !b) return;
  const cp = c.turn() === 'w' ? b.cp : -b.cp, mate = Math.abs(cp) > 2000; show(50 + 50 * (2 / (1 + Math.exp(-.004 * cp)) - 1), mate ? '#' + Math.max(1, Math.round((3000 - Math.abs(cp)) / 10)) : (cp / 100).toFixed(1));
  const m = c.moves({verbose: true}).find(x => uci(x) === b.uci); $('#msg').textContent = m ? 'Meilleur coup selon Stockfish : ' + fig(m.san) : '';
}
const G = {first: () => go(-1), prev: () => go(cur - 1), next: () => go(cur + 1), last: () => go(H.length - 1)}; document.querySelectorAll('[data-go]').forEach(b => b.onclick = G[b.dataset.go]);
addEventListener('keydown', e => { const k = {ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last'}[e.key]; if (k) { e.preventDefault(); G[k](); } });
$('#pgn').onclick = async e => { const [w, b] = D.color === 'w' ? [D.me, D.opp] : [D.opp, D.me], h = {Event: D.tournament.name, Round: D.tournament.round, White: w.name, Black: b.name, WhiteElo: w.elo, BlackElo: b.elo, TimeControl: '600', Result: res.replace('½-½', '1/2-1/2')};
  const a = el('a'); a.href = 'data:application/x-chess-pgn;charset=utf-8,' + encodeURIComponent(Object.entries(h).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join('\n') + '\n\n' + sans.map((s, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + s).join(' ') + ' ' + h.Result + '\n'); a.download = `partie-${D.id}.pgn`; a.click(); };
go(H.length - 1);
