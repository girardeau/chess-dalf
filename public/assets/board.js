// Échiquier : glisser-déposer, clic-clic, coups possibles, précoup, promotion.
const F = 'abcdefgh';
export class Board {
  constructor(el, {onMove, canMove}) {
    this.el = el; this.onMove = onMove; this.canMove = canMove; this.flipped = false; this.sel = null; this.pre = null; this.pieces = new Map(); this.targets = [];
    el.innerHTML = '<div class="sqs"></div><div class="pcs"></div>'; this.sqs = el.firstChild; this.pcs = el.lastChild;
    el.addEventListener('pointerdown', e => this.down(e)); el.addEventListener('pointermove', e => this.move(e)); el.addEventListener('pointerup', e => this.up(e)); el.addEventListener('pointercancel', () => this.cancel());
    el.addEventListener('contextmenu', e => { e.preventDefault(); this.setPre(null); this.select(null); });
    this.layout();
  }
  layout() {
    this.sqs.replaceChildren(); this.sq = {};
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const name = this.at(c, r), d = document.createElement('div'); d.className = (r + c) % 2 ? 'dk' : 'lt'; d.dataset.s = name;
      if (c === 0) d.dataset.r = name[1]; if (r === 7) d.dataset.f = name[0];
      this.sqs.append(d); this.sq[name] = d;
    }
    for (const [s, p] of this.pieces) this.place(p, s); this.marks();
  }
  flip(v = !this.flipped) { this.flipped = v; this.layout(); }
  at(c, r) { return this.flipped ? F[7 - c] + (r + 1) : F[c] + (8 - r); }
  xy(s) { const c = F.indexOf(s[0]), r = 8 - s[1]; return this.flipped ? [7 - c, 7 - r] : [c, r]; }
  place(p, s) { const [x, y] = this.xy(s); p.style.transform = `translate(${x * 100}%,${y * 100}%)`; }
  // Synchronise avec une position chess.js en animant les pièces déplacées.
  sync(chess, last, animate = true) {
    const want = new Map(); for (const row of chess.board()) for (const p of row) if (p) want.set(p.square, p.color + p.type.toUpperCase());
    const old = this.pieces, now = new Map(), free = []; this.pcs.classList.toggle('noanim', !animate);
    for (const [s, el] of old) if (want.get(s) === el.dataset.p) { now.set(s, el); want.delete(s); } else free.push([s, el]);
    if (last) free.sort((a, b) => (b[0] === last.from) - (a[0] === last.from));
    for (const [s, code] of want) {
      const i = free.findIndex(f => f[1].dataset.p === code); let el;
      if (i >= 0) el = free.splice(i, 1)[0][1]; else { el = document.createElement('div'); el.className = 'pc'; el.dataset.p = code; el.style.backgroundImage = `url(/assets/pieces/${code}.svg)`; this.place(el, last && last.to === s ? last.from : s); this.pcs.append(el); el.getBoundingClientRect(); }
      now.set(s, el);
    }
    for (const [, el] of free) el.remove();
    this.pieces = now; for (const [s, el] of now) if (el !== this.drag?.el) this.place(el, s);
    this.last = last; this.check = chess.inCheck() ? chess.findPiece({type: 'k', color: chess.turn()})[0] : null; this.marks();
  }
  marks() {
    for (const s in this.sq) { const c = this.sq[s].classList; c.toggle('last', !!this.last && (s === this.last.from || s === this.last.to)); c.toggle('sel', s === this.sel); c.toggle('chk', s === this.check); c.toggle('pre', !!this.pre && (s === this.pre.from || s === this.pre.to)); c.toggle('dot', this.targets.includes(s)); c.toggle('cap', this.targets.includes(s) && this.pieces.has(s)); }
  }
  select(s) { this.sel = s; this.targets = s ? this.canMove(s) || [] : []; this.marks(); }
  setPre(p) { this.pre = p; this.marks(); }
  square(e) { const b = this.el.getBoundingClientRect(), c = Math.floor((e.clientX - b.left) / b.width * 8), r = Math.floor((e.clientY - b.top) / b.height * 8); return c >= 0 && c < 8 && r >= 0 && r < 8 ? this.at(c, r) : null; }
  down(e) {
    if (e.button || this.promo) return; const s = this.square(e); if (!s) return;
    if (this.sel && this.sel !== s && this.targets.includes(s)) { const f = this.sel; this.select(null); this.onMove(f, s); return; }
    if (this.canMove(s) !== null && this.pieces.has(s)) { this.again = this.sel === s; this.select(s); this.drag = {el: this.pieces.get(s), from: s, moved: false, x: e.clientX, y: e.clientY}; this.el.setPointerCapture(e.pointerId); }
    else { this.select(null); if (this.pre) this.setPre(null); }
  }
  move(e) {
    const d = this.drag; if (!d) return; if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    d.moved = true; d.el.classList.add('drag'); const b = this.el.getBoundingClientRect(), q = b.width / 8; d.el.style.transform = `translate(${e.clientX - b.left - q / 2}px,${e.clientY - b.top - q / 2}px)`;
    const o = this.square(e); for (const s in this.sq) this.sq[s].classList.toggle('over', s === o);
  }
  up(e) {
    const d = this.drag; if (!d) return; this.cancel(); if (!d.moved) { if (this.again) this.select(null); return; }
    const s = this.square(e); this.pcs.classList.add('noanim'); if (s && s !== d.from && this.targets.includes(s)) { this.select(null); this.onMove(d.from, s); }
  }
  cancel() { const d = this.drag; if (!d) return; this.drag = null; d.el.classList.remove('drag'); for (const s in this.sq) this.sq[s].classList.remove('over'); for (const [s, el] of this.pieces) if (el === d.el) this.place(el, s); }
  promote(to, color) {
    return new Promise(res => { const [x, y] = this.xy(to), d = this.promo = document.createElement('div'); d.className = 'promo'; d.style.left = x * 12.5 + '%'; d.style[y ? 'bottom' : 'top'] = 0;
      for (const p of 'QNRB') { const b = document.createElement('button'); b.ariaLabel = {Q:'Dame', N:'Cavalier', R:'Tour', B:'Fou'}[p]; b.style.backgroundImage = `url(/assets/pieces/${color}${p}.svg)`; b.onclick = () => done(p.toLowerCase()); d.append(b); }
      const done = v => { d.remove(); this.promo = null; res(v); }; this.el.append(d); setTimeout(() => addEventListener('pointerdown', function f(e) { if (!d.contains(e.target)) done(null); removeEventListener('pointerdown', f, true); }, true)); });
  }
}
