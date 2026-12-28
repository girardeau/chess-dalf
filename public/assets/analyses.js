// Fiche du joueur : analyse à la suite toutes les parties qui ne l'ont pas encore été.
import { pool, review, save, api } from './reviewer.js';
const b = document.querySelector('#analyseall'), msg = document.querySelector('#analysemsg'); let running = false, stop = false;
if (b) b.onclick = async () => {
  if (running) { stop = true; b.disabled = true; return; }
  running = true; stop = false; b.textContent = 'Arrêter'; b.classList.add('alt'); let engines, total, n = 0;
  try {
    msg.textContent = 'Chargement du moteur…'; engines = await pool();
    while (!stop) {
      const {game, left} = await api('/api/analyse/suivante'); if (!game) break; total ??= left;
      const r = await review(game, engines, {stopped: () => stop, progress: p => { msg.textContent = `Partie ${n + 1} sur ${Math.max(total, n + 1)} · ${Math.round(p * 100)} %`; }});
      if (!r) break; await save(game.id, r); n++;
    }
    location.reload();
  } catch (e) { msg.textContent = e.message; b.textContent = 'Reprendre'; b.disabled = false; running = false; }
  finally { engines?.forEach(e => e.stop()); }
};
