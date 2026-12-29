// Fiche du joueur : répartition de tous les joueurs par niveau, en courbe lissée, et place du joueur dessus.
const NS = 'http://www.w3.org/2000/svg';
const s = (t, a, ...k) => { const e = document.createElementNS(NS, t); for (const x in a) e.setAttribute(x, a[x]); e.append(...k); return e; };
const num = n => n.toLocaleString('fr-FR');
const box = document.querySelector('#levels'), D = JSON.parse(box.dataset.levels), {step, elo, name} = D;

const SMOOTH = 100, TICK = 500; // lissage gaussien, en points Elo
const last = Math.max(...Object.keys(D.bins).map(Number)), max = Math.ceil((last * step + 3 * SMOOTH) / TICK) * TICK;
const bins = Array.from({length: max / step}, (_, i) => D.bins[i] ?? 0), total = bins.reduce((a, b) => a + b, 0);
const count = (a, b) => bins.slice(Math.max(0, a / step), Math.max(0, b / step)).reduce((x, y) => x + y, 0);
const density = x => bins.reduce((sum, n, i) => sum + n * Math.exp(-(((i + .5) * step - x) ** 2) / (2 * SMOOTH ** 2)), 0);
const curve = Array.from({length: max / 10 + 1}, (_, i) => [i * 10, density(i * 10)]), top = Math.max(...curve.map(p => p[1])), here = density(elo);

function draw() {
  const W = Math.max(260, box.clientWidth), H = 250, L = 12, R = 16, T = 34, B = 28, base = H - B;
  const X = e => L + (W - L - R) * e / max, Y = d => base - (base - T) * d / top, pt = ([e, d]) => X(e).toFixed(1) + ' ' + Y(d).toFixed(1);
  const area = p => `M${X(p[0][0])} ${base}L${p.map(pt).join('L')}L${X(p.at(-1)[0])} ${base}Z`, me = [elo, here];
  const svg = s('svg', {viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': box.dataset.label});
  svg.append(s('path', {d: area([...curve.filter(p => p[0] < elo), me]), class: 'below'}), s('path', {d: area([me, ...curve.filter(p => p[0] > elo)]), class: 'above'}),
    s('path', {d: 'M' + curve.map(pt).join('L'), class: 'line'}), s('line', {x1: L, x2: W - R, y1: base, y2: base, class: 'grid'}));
  for (let e = 0; e <= max; e += W < 420 ? 2 * TICK : TICK) svg.append(s('text', {x: X(e), y: H - 8, 'text-anchor': e ? (e === max ? 'end' : 'middle') : 'start'}, num(e)));
  const label = s('text', {y: 16, class: 'you'}, `${name} : ${num(elo)} Elo`), hair = s('line', {y1: T, y2: base, class: 'hair', visibility: 'hidden'});
  svg.append(hair, s('line', {x1: X(elo), x2: X(elo), y1: 24, y2: base, class: 'pin'}), s('circle', {cx: X(elo), cy: Y(here), r: 6, class: 'dot'}), label);
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; box.replaceChildren(svg, tip);
  const w = label.getComputedTextLength(); label.setAttribute('x', Math.max(L, Math.min(W - R - w, X(elo) - w / 2)));

  svg.onpointermove = ev => {
    const e = Math.max(50, Math.min(max - 50, Math.round((ev.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * max / 50) * 50)), n = count(e - 50, e + 50);
    hair.setAttribute('x1', X(e)); hair.setAttribute('x2', X(e)); hair.setAttribute('visibility', 'visible'); label.setAttribute('visibility', 'hidden');
    const b = document.createElement('b'); b.textContent = `${num(e)} Elo`;
    tip.replaceChildren(b, ` : ${num(n)} joueur${n > 1 ? 's' : ''} à ± 50, ${Math.floor(100 * count(0, e) / total)} % en dessous`);
    tip.hidden = false; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, X(e) - tip.offsetWidth / 2)) + 'px';
  };
  svg.onpointerleave = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); label.setAttribute('visibility', 'visible'); };
}
draw(); addEventListener('resize', draw);
