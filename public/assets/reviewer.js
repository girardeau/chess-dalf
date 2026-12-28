// Lance l'analyse dans le navigateur, avec quelques moteurs en parallèle, puis l'enregistre sur le serveur.
import { engine } from './common.js';
import { analyseGame } from './review.js';

export async function api(url, body = {}) {
  const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF': document.querySelector('meta[name=csrf]').content}, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'Erreur ' + r.status); return j;
}
/** Garde un cœur libre pour la page ; trois moteurs suffisent et limitent la mémoire. */
export const pool = () => Promise.all(Array.from({length: Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1))}, engine));
export const review = (game, engines, opt) => analyseGame(game.moves.split(' '), {engines, reason: game.reason, ...opt});
export const save = (id, report) => api('/api/analyse', {id, ...report});
