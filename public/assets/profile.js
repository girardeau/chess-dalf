import { fill } from './ui.js';
// Édition de la fiche : compteur de la bio et tirage de visages au hasard.
const $ = s => document.querySelector(s);
const box = $('#edit'), faces = $('#faces'), btn = $('#reroll'), msg = $('#facemsg'), bio = $('#bio');

const count = () => { $('#biocount').textContent = `${bio.value.length} / ${bio.maxLength} caractères`; };
bio.addEventListener('input', count); count();

async function draw() {
  btn.disabled = true; msg.textContent = '';
  try {
    const r = await fetch('/api/visages', {method: 'POST', headers: {'X-CSRF': $('meta[name=csrf]').content}});
    if (!r.ok) throw new Error((await r.json()).error);
    const list = await r.json();
    // Le visage sélectionné reste en tête : relancer le tirage ne le fait pas perdre.
    const kept = faces.querySelector('input:checked').parentElement;
    faces.replaceChildren(kept, ...list.map((f, i) => {
      const label = document.createElement('label'), input = document.createElement('input'), av = document.createElement('span');
      input.type = 'radio'; input.name = 'visage'; input.value = f.value; input.setAttribute('aria-label', `Visage proposé ${i + 1}`);
      av.className = 'av'; fill(av, JSON.parse(f.avatar)); label.append(input, av); return label;
    }));
  } catch (e) { msg.textContent = e.message || 'Le tirage a échoué, réessayez.'; }
  btn.disabled = false;
}
btn.addEventListener('click', draw);
box.addEventListener('toggle', () => { if (box.open && faces.children.length === 1) draw(); });
if (box.open) draw();
