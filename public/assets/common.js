import { Engine } from './bot.js';
import { openingName } from './openings.js';
import { fill } from './ui.js';
export const $ = s => document.querySelector(s);
export const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
export async function engine() { const w = new Worker('/assets/engine/stockfish-19-lite-single.js'); const e = new Engine(s => w.postMessage(s)); w.onmessage = m => e.onLine(m.data); await Promise.race([e.init(), new Promise((_, no) => { w.onerror = () => no(Error('Le moteur ne se charge pas. Rechargez la page.')); })]); e.stop = () => w.terminate(); return e; }
export function who(node, p) {
  const w = node.querySelector('.who'), a = el('span', 'av'); if (p.photo) { const i = new Image(); i.src = '/photo/' + p.id; i.alt = ''; a.append(i); } else fill(a, p.avatar);
  const t = el('div', 'nm'), l = el('div'); if (p.title) l.append(el('b', 'ti', p.title)); l.append(el('b', '', p.name), el('span', 'mut', ` (${p.elo}) `)); const f = new Image(20, 15); f.src = `/assets/flags/${p.country}.svg`; f.alt = ''; f.className = 'flag'; l.append(f); t.append(l, el('div', 'cap')); w.replaceChildren(a, t);
}
const START = {p:8, n:2, b:2, r:2, q:1}, V = {p:1, n:3, b:3, r:5, q:9}, G = {q:'♛', r:'♜', b:'♝', n:'♞', p:'♟'};
export function captured(chess, topColor) {
  const n = {w:{}, b:{}}; let bal = 0; for (const r of chess.board()) for (const p of r) if (p && p.type !== 'k') { n[p.color][p.type] = (n[p.color][p.type] || 0) + 1; bal += (p.color === 'w' ? 1 : -1) * V[p.type]; }
  for (const [id, c] of [['#top', topColor], ['#bot', topColor === 'w' ? 'b' : 'w']]) { const o = c === 'w' ? 'b' : 'w'; let s = ''; for (const t in G) s += G[t].repeat(Math.max(0, START[t] - (n[o][t] || 0))); const d = c === 'w' ? bal : -bal; const e = $(id + ' .cap'); if (e) { e.className = 'cap ' + (o === 'w' ? 'cw' : 'cb'); e.textContent = s + (d > 0 ? ' +' + d : ''); } }
}
const FIG = {K:'♚', Q:'♛', R:'♜', B:'♝', N:'♞'};
export const fig = san => san.replace(/[KQRBN]/g, m => FIG[m]);
export function moveList(sans, cur, onClick, mark) {
  const ol = $('#moves'); ol.replaceChildren();
  for (let i = 0; i < sans.length; i += 2) { const li = el('li'); li.append(el('span', 'no', i / 2 + 1 + '.')); for (const j of [i, i + 1]) if (sans[j]) { const b = el(onClick ? 'button' : 'span', 'mv' + (j === cur ? ' on' : ''), fig(sans[j])); if (onClick) b.onclick = () => onClick(j); if (mark?.(j)) b.append(mark(j)); li.append(b); } ol.append(li); }
  const on = ol.querySelector('.on'); if (on) ol.scrollTop = on.offsetTop - ol.clientHeight / 2;
  $('#opening').textContent = openingName(sans);
}
// Sons : enregistrements Kenney (CC0), voir licences/sons-kenney.txt. Plusieurs variantes évitent la répétition.
const SOUNDS = {move: ['move1', 'move2', 'move3', 'move4'], capture: ['capture1', 'capture2'], castle: ['castle'], check: ['check'], low: ['low'], start: ['start'], win: ['win'], lose: ['lose'], draw: ['draw']};
let ac, lastSound; const bufs = {}, S = {on: localStorage.getItem('son') !== '0'}; export const sound = S;
const load = n => bufs[n] ??= fetch(`/assets/sounds/${n}.mp3`).then(r => { if (!r.ok) throw Error(n); return r.arrayBuffer(); }).then(b => ac.decodeAudioData(b)).catch(() => { delete bufs[n]; });
export function loadSounds() { try { ac ??= new AudioContext(); Object.values(SOUNDS).flat().forEach(load); } catch {} }
export async function play(kind, delay = 0) {
  if (!S.on) return; const asked = performance.now();
  try {
    ac ??= new AudioContext(); const all = SOUNDS[kind], fresh = all.filter(n => n !== lastSound), pool = fresh.length ? fresh : all, n = lastSound = pool[Math.floor(Math.random() * pool.length)];
    const [buf] = await Promise.all([load(n), ac.state === 'running' ? null : ac.resume()]);
    if (!buf || !S.on || performance.now() - asked > 600) return; // trop tard : mieux vaut se taire que de décaler le son
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination); src.start(ac.currentTime + delay);
  } catch {}
}
export const fmt = ms => { ms = Math.max(0, ms); const s = ms / 1000; return s < 20 ? `0:${String(Math.floor(s)).padStart(2, '0')}.${Math.floor(ms % 1000 / 100)}` : `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`; };
export const uci = m => m.from + m.to + (m.promotion || '');
export const parse = u => ({from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4]});
