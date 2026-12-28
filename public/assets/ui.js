import { avatar } from './avatars.js';
export function drawAvatars(root = document) {
  const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); fill(e.target); }), {rootMargin: '200px'});
  root.querySelectorAll('[data-av]').forEach(el => io.observe(el));
}
export function fill(el, o = JSON.parse(el.dataset.av)) {
  const opt = {seed: 'x', facialHairProbability: o.facialHair ? 100 : 0, accessoriesProbability: o.accessories ? 100 : 0, topProbability: 100, randomizeIds: true};
  for (const k in o) opt[k] = [o[k]];
  const img = new Image(); img.alt = ''; img.src = 'data:image/svg+xml,' + encodeURIComponent(avatar(opt)); el.replaceChildren(img);
}
drawAvatars();
document.querySelectorAll('form[data-confirm]').forEach(f => { let armed = false; f.addEventListener('submit', e => { if (armed) return; e.preventDefault(); armed = true; const b = f.querySelector('button'); b.textContent = f.dataset.confirm + ' Cliquez encore pour confirmer.'; }); });

// Courbe Elo / rang : une seule série, repère et infobulle au survol.
const NS = 'http://www.w3.org/2000/svg';
const s = (t, a, ...k) => { const e = document.createElementNS(NS, t); for (const x in a) e.setAttribute(x, a[x]); e.append(...k); return e; };
document.querySelectorAll('.chart').forEach(box => {
  const pts = JSON.parse(box.dataset.points); let m = 'elo';
  const draw = () => {
    const W = Math.max(280, box.clientWidth), H = 220, L = 46, R = 14, T = 14, B = 26, v = pts.map(p => p[m]);
    let lo = Math.min(...v), hi = Math.max(...v); const pad = Math.max(m === 'elo' ? 15 : 5, (hi - lo) * .12); lo = Math.max(m === 'rank' ? 1 : 0, lo - pad); hi += pad;
    const w0 = pts[0].week, w1 = pts.at(-1).week, X = w => L + (W - L - R) * (w - w0) / (w1 - w0 || 1), Y = n => { const k = (n - lo) / (hi - lo); return m === 'elo' ? H - B - k * (H - T - B) : T + k * (H - T - B); };
    const svg = s('svg', {viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `${m === 'elo' ? 'Elo' : 'Rang'} de la semaine ${w0} à ${w1} : de ${v[0]} à ${v.at(-1)}`});
    const step = [1,2,5,10,20,25,50,100,200,250,500,1000,2000].find(x => (hi - lo) / x <= 5) || 5000;
    for (let n = Math.ceil(lo / step) * step; n <= hi; n += step) svg.append(s('line', {x1: L, x2: W - R, y1: Y(n), y2: Y(n), class: 'grid'}), s('text', {x: L - 8, y: Y(n) + 4, 'text-anchor': 'end'}, String(n)));
    const nx = Math.min(5, w1 - w0); for (let i = 0; i <= nx; i++) { const w = Math.round(w0 + (w1 - w0) * i / nx); svg.append(s('text', {x: X(w), y: H - 6, 'text-anchor': i === nx ? 'end' : i ? 'middle' : 'start'}, 'S' + w)); }
    svg.append(s('path', {d: pts.map((p, i) => (i ? 'L' : 'M') + X(p.week) + ' ' + Y(p[m])).join(''), class: 'line'}));
    const dot = s('circle', {r: 5, cx: X(w1), cy: Y(v.at(-1)), class: 'dot'}), hair = s('line', {y1: T, y2: H - B, class: 'hair', visibility: 'hidden'}), tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true;
    svg.append(hair, dot); box.replaceChildren(svg, tip);
    svg.onpointermove = e => { const x = (e.clientX - svg.getBoundingClientRect().left); const p = pts.reduce((a, b) => Math.abs(X(b.week) - x) < Math.abs(X(a.week) - x) ? b : a);
      hair.setAttribute('x1', X(p.week)); hair.setAttribute('x2', X(p.week)); hair.setAttribute('visibility', 'visible'); dot.setAttribute('cx', X(p.week)); dot.setAttribute('cy', Y(p[m]));
      tip.hidden = false; tip.textContent = `Semaine ${p.week} : ${p.elo} Elo, ${p.rank}e`; tip.style.left = Math.min(W - 170, Math.max(0, X(p.week) - 80)) + 'px'; };
    svg.onpointerleave = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); dot.setAttribute('cx', X(w1)); dot.setAttribute('cy', Y(v.at(-1))); };
  };
  draw(); addEventListener('resize', draw);
  box.previousElementSibling?.querySelectorAll('button').forEach(b => b.onclick = () => { m = b.dataset.m; box.previousElementSibling.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
});
