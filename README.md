# chess-dalf : le circuit des tournois

Jeu d'échecs PHP/JS : un joueur humain affronte 8 000 joueurs fictifs (300 à 2700 Elo, 12 styles, portrait et bio) dans des tournois en parties de 10 minutes.

## Lancer en local
PHP 8.1+ avec `pdo_sqlite` et `mbstring`, aucune autre dépendance :

    PHP_CLI_SERVER_WORKERS=4 php -S localhost:8000 -t public public/index.php

La base est créée à la première visite (moins d'une seconde) dans `data/echecs.sqlite`.

## Déployer sur Railway
1. Créer un service à partir de ce dépôt ; Railway utilise le `Dockerfile`.
2. **Ajouter un volume** au service, monté par exemple sur `/data`. Sans volume, comptes et classement sont effacés à chaque déploiement. L'application trouve le volume toute seule.
3. Générer un domaine dans Settings > Networking.

Garder une seule instance : SQLite ne se partage pas entre machines.

## Organisation
| Fichier | Rôle |
|---|---|
| `app/data.php` | Pays, noms, métiers, phrases de bio, styles |
| `app/world.php` | Création des joueurs, appariements, semaine simulée du circuit |
| `app/tournament.php` | Tournois proposés, rondes, Elo, classements |
| `app/pages.php` | Pages et API |
| `public/assets/bot.js` | Choix des coups selon l'Elo et le style, temps de réflexion |
| `public/assets/profile.js` | Édition de la fiche du joueur : bio et tirage de visages |
| `public/assets/levels.js` | Courbe de répartition des niveaux sur la fiche (`levels_section` dans `pages.php`) |
| `app/analysis.php` | Enregistrement des analyses de parties (table `analyses`, un objet par demi-coup) |
| `public/assets/review.js` | Analyse d'une partie : classement des coups, précision |
| `public/assets/reviewer.js`, `analyses.js` | Lancement dans le navigateur, analyse en lot depuis la fiche |
| `app/personality.php`, `public/assets/personality*.js` | Personnalité du joueur, déduite de ses parties |
| `public/assets/refutation.js` | Suite qui punit une gaffe et matériel perdu, recherchés à l'affichage du coup |
| `public/assets/openings.js` | Répertoire d'ouvertures |

## Réglages utiles
- Force des adversaires : table `NOISE` de `bot.js`, à vérifier avec `node tools/calibrate.mjs pairs 24 1200:1400` (les écarts mesurés doivent approcher 200) ou `anchor 24 1700` (contre Stockfish bridé à cet Elo, disponible à partir de 1320).
- Personnalité : les repères (`personality-base.js`) viennent de parties simulées entre les 12 styles. À refaire si les styles ou le répertoire de `bot.js` changent : `node tools/personality.mjs play 80 parties.jsonl`, puis `fit`, `phases` et `test` sur ce fichier.
- Vraies photos : déposer `photos/{id du joueur}.jpg` dans le dossier de données, elles remplacent le portrait dessiné.
- Seuils de l'analyse : fonction `classify` de `review.js` (approximation dès 5 % de chances de gain perdues, erreur dès 10 %, gaffe dès 20 %). Après un changement, augmenter `VERSION` (`review.js`) et `ANALYSIS_VERSION` (`app/analysis.php`) : les parties seront à réanalyser. `node tools/review.mjs 6 600 1200 1800` vérifie que la précision suit l'Elo.
- Vérification du moteur de tournois : `php tools/check.php`.

## Limite connue
Stockfish tourne dans le navigateur : le serveur fait confiance au résultat envoyé. C'est sans conséquence en solo ; un classement public compétitif demanderait une vérification côté serveur.

## Licences
Stockfish.js est sous GPL-3.0 (voir `licences/`). Pièces : cburnett, CC BY-SA 3.0. Sons : Kenney, CC0. Détails sur la page `/credits`.
