<?php
declare(strict_types=1);

function route(string $path, string $method): void {
    if ($method === 'POST') { check_csrf(); post($path); return; }
    $me = me();
    if (preg_match('~^/joueur/(\d+)$~', $path, $m)) { player_page((int) $m[1]); return; }
    if (preg_match('~^/tournoi/(\d+)$~', $path, $m)) { tournament_page((int) $m[1]); return; }
    if (preg_match('~^/partie/(\d+)$~', $path, $m)) { game_page((int) $m[1]); return; }
    switch ($path) {
        case '/': $me ? home($me) : landing(); return;
        case '/connexion': $me ? redirect('/') : auth_page(false); return;
        case '/inscription': $me ? redirect('/') : auth_page(true); return;
        case '/classement': ranking(); return;
        case '/credits': credits(); return;
    }
    if (in_array($path, ['/jouer', '/tournois', '/historique'], true) && !$me) redirect('/connexion');
    match ($path) { '/jouer' => play_page($me), '/tournois' => tournaments_page($me), '/historique' => redirect('/joueur/' . $me['id']), default => throw new HttpError(404, 'Page introuvable') };
}

function post(string $path): void {
    if ($path === '/inscription') { signup(); return; }
    if ($path === '/connexion') { login(); return; }
    $me = me() ?? throw new HttpError(401, 'Connectez-vous d\'abord.');
    switch ($path) {
        case '/deconnexion': $_SESSION = []; session_regenerate_id(true); redirect('/');
        case '/tournois/inscrire': tx(fn() => join_tournament($me, (string) ($_POST['key'] ?? ''))); redirect('/jouer');
        case '/tournois/abandon': $t = tx(fn() => withdraw($me)); redirect($t ? "/tournoi/$t" : '/tournois');
        case '/fiche': save_profile($me); redirect('/joueur/' . $me['id']);
        case '/api/visages': header('Content-Type: application/json'); echo json_encode(random_faces(11)); return;
        case '/api/partie': api_game($me); return;
        case '/api/analyse': api_analysis($me, false); return;
        case '/api/analyse/suivante': api_analysis($me, true); return;
    }
    throw new HttpError(404, 'Page introuvable');
}

const BIO_MAX = 200;

/** Visages tirés au hasard, tous âges et origines. Chacun est signé : seul un portrait proposé ici peut être enregistré. */
function random_faces(int $n): array {
    $out = [];
    while (count($out) < $n) {
        $a = make_avatar(pick(['m', 'f']), mt_rand(14, 80), explode_pool(pick(array_values(POOLS))));
        $out[$a] = ['avatar' => $a, 'value' => hash_hmac('sha256', $a, csrf()) . $a];
    }
    return array_values($out);
}
function explode_pool(array $pool): array { return array_map(fn($x) => explode(',', $x), $pool); }

/** Bio et portrait du joueur humain ; un visage vide garde le portrait actuel. */
function save_profile(array $me): void {
    $bio = $_POST['bio'] ?? ''; $face = $_POST['visage'] ?? '';
    if (!is_string($bio) || !is_string($face) || !mb_check_encoding($bio, 'UTF-8')) throw new HttpError(400, 'Requête invalide.');
    $bio = trim(preg_replace(['/\r\n?/', '/[^\P{C}\n\x{200D}]/u', '/\n{2,}/'], ["\n", '', "\n"], $bio));
    if (mb_strlen($bio) > BIO_MAX) throw new HttpError(422, 'La bio ne doit pas dépasser ' . BIO_MAX . ' caractères.');
    $avatar = $me['avatar'];
    if ($face !== '') {
        $avatar = substr($face, 64);
        if (!hash_equals(hash_hmac('sha256', $avatar, csrf()), substr($face, 0, 64))) throw new HttpError(400, 'Ce visage n\'est plus disponible, choisissez-en un autre.');
    }
    q('UPDATE players SET bio=?, avatar=? WHERE id=?', [$bio, $avatar, $me['id']]);
}

/** Toutes les actions de la partie en cours : start, move, end. */
function api_game(array $me): void {
    header('Content-Type: application/json'); session_write_close();
    $in = json_decode(file_get_contents('php://input') ?: '', true) ?: [];
    $out = tx(function () use ($me, $in) {
        $g = row('SELECT g.* FROM games g JOIN tournaments t ON t.id=g.tournament_id WHERE g.id=? AND g.human=1 AND t.human_id=?', [(int) ($in['id'] ?? 0), $me['id']]) ?? throw new HttpError(404, 'Partie inconnue.');
        $act = $in['action'] ?? '';
        if ($g['result'] === null) {
            $now = (int) (microtime(true) * 1000);
            if ($act === 'start') { if (!$g['started']) q('UPDATE games SET started=?, moved=? WHERE id=?', [$now, $now, $g['id']]); return ['ok' => 1]; }
            $moves = $in['moves'] ?? ''; $clock = fn($k) => max(0, min(GAME_MS, (int) ($in[$k] ?? 0)));
            if (!is_string($moves) || strlen($moves) > 6000 || !preg_match('~^([a-h][1-8][a-h][1-8][qrbn]?( |$))*$~D', $moves) || !str_starts_with($moves, $g['moves'])) throw new HttpError(409, 'Cette partie a avancé dans un autre onglet.');
            if (in_array($act, ['move', 'end'], true)) q('UPDATE games SET moves=?, wclock=?, bclock=?, moved=? WHERE id=?', [$moves, $clock('wclock'), $clock('bclock'), $now, $g['id']]);
            if ($act === 'move') return ['ok' => 1];
            if ($act !== 'end' || !in_array($in['result'] ?? null, [0, 1, 0.5], false) || !in_array($in['reason'] ?? '', ['mat', 'abandon', 'temps', 'pat', 'répétition', 'matériel insuffisant', '50 coups', 'accord mutuel'], true)) throw new HttpError(400, 'Requête invalide.');
            end_game(row('SELECT * FROM games WHERE id=?', [$g['id']]), $me['id'], (float) $in['result'], $in['reason']);
        } elseif ($act !== 'end') return ['over' => 1];
        $g = row('SELECT * FROM games WHERE id=?', [$g['id']]); $t = row('SELECT * FROM tournaments WHERE id=?', [$g['tournament_id']]);
        $p = row('SELECT * FROM players WHERE id=?', [$me['id']]); $s = standings((int) $t['id'])[$me['id']];
        return ['delta' => (int) ((int) $g['white'] === $me['id'] ? $g['wdelta'] : $g['bdelta']), 'elo' => $p['elo'], 'rank' => $s['rank'], 'score' => pts($s['score']), 'players' => $t['players'], 'done' => $t['status'] === 'done', 'tid' => $t['id'], 'gid' => $g['id'], 'round' => $g['round'], 'rounds' => $t['rounds']];
    });
    echo json_encode($out);
}

function signup(): void {
    $u = trim((string) ($_POST['username'] ?? '')); $pw = (string) ($_POST['password'] ?? ''); $elo = (int) ($_POST['elo'] ?? 400);
    $country = isset(COUNTRIES[$_POST['country'] ?? '']) ? $_POST['country'] : 'fr';
    if (!preg_match('/^[\p{L}\p{N}_ -]{3,20}$/u', $u)) { auth_page(true, 'Le pseudo doit faire 3 à 20 caractères (lettres, chiffres, espace, tiret).'); return; }
    if (strlen($pw) < 8) { auth_page(true, 'Le mot de passe doit faire au moins 8 caractères.'); return; }
    if (!in_array($elo, array_keys(START), true)) $elo = 400;
    $hash = password_hash($pw, PASSWORD_DEFAULT);
    $id = tx(function () use ($u, $hash, $elo, $country) {
        if (row('SELECT 1 FROM users WHERE username=?', [$u])) return null;
        foreach (POOLS['fr'] as $s) $pool[] = explode(',', $s);
        q('INSERT INTO players(first,country,birth,is_human,avatar,elo,elo_prev,peak,strength) VALUES(?,?,?,1,?,?,?,?,?)', [$u, $country, 1990, make_avatar(pick(['m', 'f']), 30, $pool), $elo, $elo, $elo, $elo]);
        $pid = (int) db()->lastInsertId(); snapshot([$pid], week());
        q('INSERT INTO users(username,pass,player_id) VALUES(?,?,?)', [$u, $hash, $pid]);
        return (int) db()->lastInsertId();
    });
    if (!$id) { auth_page(true, 'Ce pseudo est déjà pris.'); return; }
    session_regenerate_id(true); $_SESSION['uid'] = $id; redirect('/tournois');
}
function login(): void {
    $u = row('SELECT * FROM users WHERE username=?', [trim((string) ($_POST['username'] ?? ''))]);
    if (!password_verify((string) ($_POST['password'] ?? ''), $u['pass'] ?? '$2y$10$abcdefghijklmnopqrstuuJ6E1Yz0r3b1vQ3m0y6n8q2w4e6r8t0y')) { usleep(600000); auth_page(false, 'Pseudo ou mot de passe incorrect.'); return; }
    session_regenerate_id(true); $_SESSION['uid'] = $u['id']; redirect('/');
}

const START = [300 => 'Je débute', 600 => 'Je connais les règles', 900 => 'Je joue de temps en temps', 1200 => 'Joueur régulier', 1600 => 'Joueur de club', 2000 => 'Expert'];

function page(string $title, string $body, string $cls = '', string $scripts = ''): void {
    [$body, $scripts, $ui] = preg_replace_callback('~(<script type="module" src=")(/assets/[\w-]+\.js)"~', fn($m) => $m[1] . asset($m[2]) . '"', [$body, $scripts, '<script type="module" src="/assets/ui.js"></script>']);
    $me = me(); $cur = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $nav = $me ? ['/' => ['⌂', 'Accueil'], '/jouer' => ['♞', 'Jouer'], '/tournois' => ['🏆', 'Tournois'], '/classement' => ['≡', 'Classement'], '/joueur/' . $me['id'] => ['↗', 'Mon parcours']] : ['/' => ['⌂', 'Accueil'], '/classement' => ['≡', 'Classement']];
    echo '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . h($title) . ' · chess-dalf</title><meta name="csrf" content="' . csrf() . '"><link rel="icon" href="/assets/pieces/wN.svg"><link rel="stylesheet" href="' . asset('/assets/style.css') . '">' . import_map() . '</head><body class="' . $cls . '"><nav class="side"><a class="logo" href="/"><img src="/assets/pieces/wN.svg" alt="" width="34" height="34"><span>chess-dalf</span></a>';
    foreach ($nav as $u => [$i, $l]) echo '<a href="' . $u . '"' . ($cur === $u ? ' class="on" aria-current="page"' : '') . '><i aria-hidden="true">' . $i . '</i><span>' . $l . '</span></a>';
    echo '<div class="grow"></div>';
    if ($me) echo '<a class="mebox" href="/joueur/' . $me['id'] . '" title="Voir ma fiche">' . avatar($me, 34) . '<div><b>' . h($me['username']) . '</b><small>' . $me['elo'] . ' Elo</small></div></a><form method="post" action="/deconnexion">' . csrf_field() . '<button class="link">Déconnexion</button></form>';
    else echo '<a class="btn small" href="/inscription"><span>S\'inscrire</span></a><a href="/connexion"><span>Connexion</span></a>';
    echo '<a class="cr" href="/credits">Crédits</a></nav><main>' . $body . '</main>' . $ui . $scripts . '</body></html>';
}
function csrf_field(): string { return '<input type="hidden" name="csrf" value="' . csrf() . '">'; }

function board_preview(): string {
    $rows = ['r_bqkb_r', 'pppp_ppp', '__n__n__', '____p___', '__B_P___', '_____N__', 'PPPP_PPP', 'RNBQK__R']; $o = '';
    foreach ($rows as $r => $l) for ($c = 0; $c < 8; $c++) { $p = $l[$c]; $o .= '<div class="' . (($r + $c) % 2 ? 'dk' : 'lt') . '">' . ($p !== '_' ? '<img alt="" src="/assets/pieces/' . (ctype_upper($p) ? 'w' : 'b') . strtoupper($p) . '.svg">' : '') . '</div>'; }
    return '<div class="preview" aria-hidden="true">' . $o . '</div>';
}

function landing(): void {
    $top = ''; foreach (rows('SELECT * FROM players ORDER BY elo DESC LIMIT 5') as $i => $p) $top .= '<tr><td>' . ($i + 1) . '</td><td>' . plink($p) . '</td><td class="n">' . $p['elo'] . '</td></tr>';
    page('Jouez aux échecs en tournoi', '<section class="hero">' . board_preview() . '<div><h1>Gravissez le classement, un tournoi à la fois</h1><p>' . number_format(POPULATION, 0, ',', ' ') . ' adversaires de 300 à 2700 Elo, chacun avec son style. Des parties de 10 minutes, un classement mondial qui bouge chaque semaine.</p><a class="btn big" href="/inscription">Commencer</a><p class="mut">Déjà inscrit ? <a href="/connexion">Connexion</a></p></div></section><section class="card"><h2>Le sommet du classement</h2><table>' . $top . '</table></section>');
}

function auth_page(bool $new, string $err = ''): void {
    if ($err) http_response_code(422);
    $b = '<div class="card auth"><h1>' . ($new ? 'Créer mon joueur' : 'Connexion') . '</h1>' . ($err ? '<p class="err" role="alert">' . h($err) . '</p>' : '') . '<form method="post">' . csrf_field()
      . '<label>Pseudo<input name="username" required minlength="3" maxlength="20" autocomplete="username" value="' . h($_POST['username'] ?? '') . '"></label><label>Mot de passe<input type="password" name="password" required ' . ($new ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"') . '></label>';
    if ($new) {
        $b .= '<label>Pays<select name="country">'; $c = COUNTRIES; uasort($c, fn($a, $b) => strcoll(iconv('UTF-8', 'ASCII//TRANSLIT', $a[0]), iconv('UTF-8', 'ASCII//TRANSLIT', $b[0]))); foreach ($c as $k => $v) $b .= "<option value=\"$k\"" . ($k === 'fr' ? ' selected' : '') . '>' . h($v[0]) . '</option>';
        $b .= '</select></label><fieldset><legend>Mon niveau de départ</legend>'; foreach (START as $e => $l) $b .= '<label class="radio"><input type="radio" name="elo" value="' . $e . '"' . ($e === 600 ? ' checked' : '') . '><span>' . $l . '</span><b>' . $e . '</b></label>'; $b .= '</fieldset>';
    }
    page($new ? 'Inscription' : 'Connexion', $b . '<button class="btn big">' . ($new ? 'Entrer dans le circuit' : 'Se connecter') . '</button></form><p class="mut">' . ($new ? 'Déjà un compte ? <a href="/connexion">Connexion</a>' : 'Nouveau ? <a href="/inscription">Créer mon joueur</a>') . '</p></div>');
}

function chart_html(int $pid): string {
    $h = rows('SELECT week, elo, rank FROM elo_history WHERE player_id=? ORDER BY week', [$pid]);
    if (count($h) < 2) return '<p class="mut">La courbe apparaîtra après le premier tournoi terminé.</p>';
    return '<div class="tabs" role="group" aria-label="Mesure"><button data-m="elo" class="on">Elo</button><button data-m="rank">Rang mondial</button></div><div class="chart" data-points="' . h(json_encode($h)) . '"></div>';
}
function stats_tiles(array $p): string {
    $m = [1 => 0, 2 => 0, 3 => 0]; foreach (rows("SELECT e.rank r, COUNT(*) c FROM entries e JOIN tournaments t ON t.id=e.tournament_id WHERE e.player_id=? AND e.rank<=3 AND t.status='done' GROUP BY e.rank", [$p['id']]) as $r) $m[$r['r']] = $r['c'];
    $pc = $p['games'] ? round(100 * ($p['wins'] + $p['draws'] / 2) / $p['games']) : 0;
    return '<div class="tiles"><div><small>Elo</small><b>' . $p['elo'] . '</b><span>record ' . $p['peak'] . '</span></div><div><small>Rang mondial</small><b>' . number_format(rank_of((int) $p['elo']), 0, ',', ' ') . '<sup>' . (rank_of((int) $p['elo']) === 1 ? 'er' : 'e') . '</sup></b><span>sur ' . number_format((int) val('SELECT COUNT(*) FROM players'), 0, ',', ' ') . '</span></div><div><small>Parties</small><b>' . $p['games'] . '</b><span>' . $p['wins'] . ' V · ' . $p['draws'] . ' N · ' . $p['losses'] . ' D (' . $pc . ' %)</span></div><div><small>Podiums</small><b class="med">🥇' . $m[1] . ' 🥈' . $m[2] . ' 🥉' . $m[3] . '</b><span>depuis la semaine 1</span></div></div>';
}

function home(array $me): void {
    $l = level_of((int) $me['elo']); $t = active_tournament($me['id']); $g = current_game($me['id']);
    $b = '<header class="ph">' . avatar($me, 72) . '<div><h1>Bonjour ' . h($me['username']) . '</h1><p>' . h($l['name']) . ($l['next'] ? ' · encore ' . ($l['next'][0] - $me['elo']) . ' points avant « ' . h($l['next'][1]) . ' »' : '') . '</p><div class="bar"><i style="width:' . $l['pct'] . '%"></i></div></div></header>';
    if ($t && $g) { $o = row('SELECT * FROM players WHERE id=?', [(int) $g['white'] === $me['id'] ? $g['black'] : $g['white']]); $b .= '<section class="card next"><div>' . avatar($o, 64) . '<div><small>' . h($t['name']) . ' · ronde ' . $t['round'] . ' sur ' . $t['rounds'] . '</small><h2>' . h(pname($o)) . ' (' . $o['elo'] . ')</h2><p>' . STYLES[$o['style']][1] . ' ' . STYLES[$o['style']][0] . '</p></div></div><a class="btn big" href="/jouer">' . ($g['started'] ? 'Reprendre la partie' : 'Jouer la ronde') . '</a></section>'; }
    else $b .= '<section class="card next"><div><h2>Aucun tournoi en cours</h2><p>Choisissez le prochain rendez-vous du circuit.</p></div><a class="btn big" href="/tournois">Voir les tournois</a></section>';
    $b .= stats_tiles($me) . '<div class="cols"><section class="card"><h2>Mon évolution</h2>' . chart_html($me['id']) . '</section><section class="card"><h2>Mes derniers tournois</h2>' . history_table($me['id'], 6) . '</section></div>';
    $top = ''; foreach (rows('SELECT * FROM players ORDER BY elo DESC LIMIT 5') as $i => $p) $top .= '<tr><td>' . ($i + 1) . '</td><td>' . plink($p) . '</td><td class="n">' . $p['elo'] . '</td><td class="n">' . delta($p['elo'] - $p['elo_prev']) . '</td></tr>';
    $up = ''; foreach (rows('SELECT * FROM players ORDER BY elo-elo_prev DESC LIMIT 5') as $p) $up .= '<tr><td>' . plink($p) . '</td><td class="n">' . $p['elo'] . '</td><td class="n">' . delta($p['elo'] - $p['elo_prev']) . '</td></tr>';
    page('Accueil', $b . '<div class="cols"><section class="card"><h2>Tête du classement</h2><table>' . $top . '</table></section><section class="card"><h2>Progressions de la semaine</h2><table>' . $up . '</table></section></div>');
}

function history_table(int $pid, int $limit): string {
    $r = rows("SELECT t.*, e.score, e.rank, e.elo_before, e.elo_after FROM entries e JOIN tournaments t ON t.id=e.tournament_id WHERE e.player_id=? ORDER BY t.id DESC LIMIT $limit", [$pid]);
    if (!$r) return '<p class="mut">Pas encore de tournoi.</p>';
    $b = '<table><thead><tr><th>Tournoi</th><th class="n">Place</th><th class="n">Points</th><th class="n">Elo</th></tr></thead>';
    foreach ($r as $t) $b .= '<tr><td><a href="/tournoi/' . $t['id'] . '">' . h($t['name']) . '</a><small class="mut"> sem. ' . $t['week'] . '</small></td><td class="n">' . ($t['status'] === 'open' ? 'en cours' : medal((int) $t['rank']) . ' / ' . $t['players']) . '</td><td class="n">' . pts($t['score']) . ' / ' . $t['rounds'] . '</td><td class="n">' . delta($t['elo_after'] - $t['elo_before']) . '</td></tr>';
    return $b . '</table>';
}
function medal(int $r): string { return ([1 => '🥇 ', 2 => '🥈 ', 3 => '🥉 '][$r] ?? '') . $r; }

function tournaments_page(array $me): void {
    if ($t = active_tournament($me['id'])) $b = '<h1>Tournois</h1><section class="card next"><div><div><small>En cours</small><h2>' . h($t['name']) . '</h2><p>Ronde ' . $t['round'] . ' sur ' . $t['rounds'] . '</p></div></div><a class="btn" href="/tournoi/' . $t['id'] . '">Classement du tournoi</a><a class="btn big" href="/jouer">Jouer</a></section><p class="mut">Un seul tournoi à la fois : terminez celui-ci pour en choisir un autre.</p>';
    else {
        $b = '<h1>Tournois de la semaine ' . (week() + 1) . '</h1><p class="mut">Parties de 10 minutes par joueur, couleurs tirées au sort. Chaque tournoi terminé fait avancer le circuit d\'une semaine.</p><div class="offers">';
        foreach (offers($me) as $o) $b .= '<article class="card offer' . ($o['locked'] ? ' locked' : '') . '"><h2>' . h($o['name']) . '</h2><p>' . h($o['text']) . '</p><ul><li>' . $o['players'] . ' joueurs</li><li>' . $o['rounds'] . ' rondes, ' . $o['format'] . '</li><li>' . ($o['locked'] ? 'dès ' . $o['min'] . ' Elo' : 'de ' . $o['lo'] . ' à ' . $o['hi'] . ' Elo') . '</li></ul>' . ($o['locked'] ? '<button class="btn" disabled>🔒 ' . $o['min'] . ' Elo requis</button>' : '<form method="post" action="/tournois/inscrire">' . csrf_field() . '<input type="hidden" name="key" value="' . $o['key'] . '"><button class="btn">S\'inscrire</button></form>') . '</article>';
        $b .= '</div>';
    }
    page('Tournois', $b . '<section class="card"><h2>Mon historique</h2>' . history_table($me['id'], 50) . '</section>');
}

function tournament_page(int $id): void {
    $t = row('SELECT * FROM tournaments WHERE id=?', [$id]) ?? throw new HttpError(404, 'Tournoi introuvable'); $me = me(); $mine = $me && $t['human_id'] === $me['id'];
    $b = '<h1>' . h($t['name']) . '</h1><p class="mut">Semaine ' . $t['week'] . ' · ' . $t['players'] . ' joueurs · ' . $t['format'] . ' · Elo moyen ' . $t['avg_elo'] . ' · ' . ($t['status'] === 'open' ? 'ronde ' . $t['round'] . ' sur ' . $t['rounds'] : 'terminé') . '</p>';
    if ($mine && $t['status'] === 'open') $b .= '<p class="row"><a class="btn big" href="/jouer">Jouer la ronde ' . $t['round'] . '</a></p>';
    $gs = rows('SELECT * FROM games WHERE tournament_id=? ORDER BY round, human DESC, id', [$id]); $st = standings($id); $num = array_map(fn($e) => $e['rank'], $st); $cell = [];
    foreach ($gs as $g) {
        if ($g['black'] === null) { $cell[$g['white']][$g['round']] = '<td class="c w">exempt</td>'; continue; }
        foreach ([['white', 'black', $g['result']], ['black', 'white', $g['result'] === null ? null : 1 - $g['result']]] as [$x, $y, $s]) {
            $txt = ($s === null ? '…' : ($s == 1 ? '1' : ($s == .5 ? '½' : '0'))) . '<small>' . ($x === 'white' ? '○' : '●') . $num[$g[$y]] . '</small>';
            $cell[$g[$x]][$g['round']] = '<td class="c ' . ($s === null ? '' : ($s == 1 ? 'w' : ($s == .5 ? 'd' : 'l'))) . '" title="contre ' . h(pname($st[$g[$y]])) . '">' . ($g['human'] && $s !== null ? '<a href="/partie/' . $g['id'] . '">' . $txt . '</a>' : $txt) . '</td>';
        }
    }
    $b .= '<section class="card scroll"><table class="cross"><thead><tr><th>#</th><th>Joueur</th><th class="n">Elo</th>'; if ($gs) for ($r = 1; $r <= $t['rounds']; $r++) $b .= "<th class=\"c\">R$r</th>"; $b .= '<th class="n">Points</th><th class="n" title="Départage : somme des points des adversaires">Dép.</th><th class="n">± Elo</th></tr></thead>';
    foreach ($st as $pid => $e) { $b .= '<tr' . ($me && $pid === $me['id'] ? ' class="me"' : '') . '><td>' . ($t['status'] === 'done' ? medal((int) $e['rank']) : $e['rank']) . '</td><td>' . plink($e) . '</td><td class="n">' . $e['elo_before'] . '</td>'; if ($gs) for ($r = 1; $r <= $t['rounds']; $r++) $b .= $cell[$pid][$r] ?? '<td></td>'; $b .= '<td class="n"><b>' . pts($e['score']) . '</b></td><td class="n mut">' . pts($e['tb']) . '</td><td class="n">' . delta($e['elo_after'] - $e['elo_before']) . '</td></tr>'; }
    $b .= '</table></section>' . ($gs ? '<p class="mut">○ avec les Blancs, ● avec les Noirs, suivi de la place de l\'adversaire. Vos parties sont cliquables.</p>' : '<p class="mut">Tournoi du circuit : seuls le classement et les points sont conservés.</p>');
    if ($mine && $t['status'] === 'open') $b .= '<form method="post" action="/tournois/abandon" data-confirm="Quitter ce tournoi ? La partie en cours sera perdue.">' . csrf_field() . '<button class="link">Abandonner le tournoi</button></form>';
    page($t['name'], $b);
}

/** Colonnes du classement : [libellé, colonne numérique, expression SQL, décroissant au premier clic]. */
function ranking_columns(): array {
    $style = "CASE WHEN is_human THEN 'humain'"; foreach (STYLES as $k => $v) $style .= " WHEN style='$k' THEN '" . sort_key($v[0]) . "'";
    return [
        'rang' => ['Rang', false, '-elo', false], 'joueur' => ['Joueur', false, "sort_key(last || ' ' || first)", false], 'style' => ['Style', false, $style . ' END', false],
        'elo' => ['Elo', true, 'elo', true], 'semaine' => ['Semaine', true, 'elo - elo_prev', true], 'places' => ['Places', true, 'places', true],
    ];
}
function ranking(): void {
    $cols = ranking_columns(); $tri = $_GET['tri'] ?? ''; if (!is_string($tri) || !isset($cols[$tri]) || isset($_GET['moi'])) $tri = 'rang'; // « Me trouver » suppose l'ordre par défaut
    $desc = isset($_GET['moi']) ? false : match ($_GET['ordre'] ?? '') { 'asc' => false, 'desc' => true, default => $cols[$tri][3] };
    $s = trim((string) ($_GET['q'] ?? '')); $c = (string) ($_GET['pays'] ?? ''); $st = (string) ($_GET['style'] ?? ''); $me = me(); $w = ['1=1']; $a = [];
    if ($s !== '') { $w[] = "(first || ' ' || last) LIKE ? ESCAPE '\\'"; $a[] = '%' . addcslashes($s, '%_\\') . '%'; }
    if (isset(COUNTRIES[$c])) { $w[] = 'country=?'; $a[] = $c; } if (isset(STYLES[$st])) { $w[] = 'style=? AND is_human=0'; $a[] = $st; }
    $w = implode(' AND ', $w); $n = (int) val("SELECT COUNT(*) FROM players WHERE $w", $a); $per = 50; $pages = max(1, (int) ceil($n / $per));
    $page = isset($_GET['moi']) && $me ? (int) floor((int) val('SELECT COUNT(*) FROM players WHERE elo > ? OR (elo = ? AND id < ?)', [$me['elo'], $me['elo'], $me['id']]) / $per) + 1 : (int) ($_GET['page'] ?? 1); $page = max(1, min($pages, $page));
    $b = '<h1>Classement mondial</h1><p class="mut">Semaine ' . week() . ' · ' . number_format($n, 0, ',', ' ') . ' joueurs</p><form class="filters" method="get"><input name="q" placeholder="Nom du joueur" aria-label="Nom du joueur" value="' . h($s) . '"><select name="pays" aria-label="Pays"><option value="">Tous les pays</option>';
    foreach (COUNTRIES as $k => $v) $b .= "<option value=\"$k\"" . ($k === $c ? ' selected' : '') . '>' . h($v[0]) . '</option>'; $b .= '</select><select name="style" aria-label="Style"><option value="">Tous les styles</option>';
    foreach (STYLES as $k => $v) $b .= "<option value=\"$k\"" . ($k === $st ? ' selected' : '') . '>' . h($v[0]) . '</option>'; $b .= '</select>' . ($tri !== 'rang' || $desc ? '<input type="hidden" name="tri" value="' . $tri . '"><input type="hidden" name="ordre" value="' . ($desc ? 'desc' : 'asc') . '">' : '') . '<button class="btn">Filtrer</button>' . ($me ? '<a class="btn alt" href="/classement?moi=1">Me trouver</a>' : '') . '</form><section class="card scroll"><table class="sortable"><thead><tr>';
    $u = fn($p, $t, $d) => '/classement?' . h(http_build_query(array_filter(['q' => $s, 'pays' => $c, 'style' => $st, 'page' => $p > 1 ? $p : null] + ($t === 'rang' && !$d ? [] : ['tri' => $t, 'ordre' => $d ? 'desc' : 'asc']), fn($v) => $v !== null && $v !== '')));
    foreach ($cols as $k => [$label, $num, , $first]) { $on = $k === $tri; $b .= '<th' . ($num ? ' class="n"' : '') . ($on ? ' aria-sort="' . ($desc ? 'descending' : 'ascending') . '"' : '') . '><a href="' . $u(1, $k, $on ? !$desc : $first) . '">' . $label . '<i aria-hidden="true">' . ($on ? ($desc ? '▼' : '▲') : '↕') . '</i></a></th>'; }
    $b .= '</tr></thead>';
    // Les places gagnées se calculent sur tout le classement, avant les filtres, et seulement si le tri le demande.
    $from = $tri === 'places' ? 'players JOIN (SELECT id AS pid, RANK() OVER (ORDER BY elo_prev DESC) - RANK() OVER (ORDER BY elo DESC) AS places FROM players) ON pid = id' : 'players';
    foreach (rows("SELECT * FROM $from WHERE $w ORDER BY " . $cols[$tri][2] . ($desc ? ' DESC' : '') . ", elo DESC, id LIMIT $per OFFSET " . ($page - 1) * $per, $a) as $p) { $r = rank_of((int) $p['elo']); $rp = 1 + (int) val('SELECT COUNT(*) FROM players WHERE elo_prev > ?', [$p['elo_prev']]); $b .= '<tr' . ($me && $p['id'] === $me['id'] ? ' class="me"' : '') . '><td>' . $r . '</td><td>' . plink($p) . '</td><td>' . ($p['is_human'] ? '<span class="mut">Humain</span>' : STYLES[$p['style']][1] . ' ' . STYLES[$p['style']][0]) . '</td><td class="n"><b>' . $p['elo'] . '</b></td><td class="n">' . delta($p['elo'] - $p['elo_prev']) . '</td><td class="n">' . ($rp === $r ? '<span class="mut">=</span>' : ($rp > $r ? '<span class="up">▲ ' . ($rp - $r) . '</span>' : '<span class="down">▼ ' . ($r - $rp) . '</span>')) . '</td></tr>'; }
    page('Classement', $b . '</table></section><div class="pager">' . ($page > 1 ? '<a class="btn alt" href="' . $u($page - 1, $tri, $desc) . '">← Précédents</a>' : '') . "<span>Page $page sur $pages</span>" . ($page < $pages ? '<a class="btn alt" href="' . $u($page + 1, $tri, $desc) . '">Suivants →</a>' : '') . '</div>');
}

function player_page(int $id): void {
    $p = row('SELECT * FROM players WHERE id=?', [$id]) ?? throw new HttpError(404, 'Joueur introuvable'); $st = STYLES[$p['style']]; $t = title_of((int) $p['elo']); $mine = me() && me()['id'] === $id;
    $b = '<header class="ph">' . avatar($p, 112) . '<div><h1>' . ($t ? '<b class="ti">' . $t . '</b> ' : '') . h(pname($p)) . ' ' . flag($p['country']) . '</h1>' . ($p['is_human'] ? '<p>' . h(level_of((int) $p['elo'])['name']) . ' <a class="chip" id="stylechip" href="#perso" hidden></a></p>' . ($p['bio'] !== '' ? '<p class="bio">' . nl2br(h($p['bio'])) . '</p>' : '') : '<p class="bio">' . nl2br(h($p['bio'])) . '</p><p><span class="chip">' . $st[1] . ' ' . $st[0] . '</span> <span class="mut">' . ((int) date('Y') - $p['birth']) . ' ans · ' . h($st[2]) . '</span></p>') . '</div></header>' . ($mine ? profile_form($p) : '') . stats_tiles($p);
    $b .= levels_section($p, $mine) . '<div class="cols"><section class="card"><h2>Évolution</h2>' . chart_html($id) . '</section><section class="card"><h2>Tournois</h2>' . history_table($id, 30) . '</section></div>' . personality_section($p);
    $gs = rows('SELECT g.*, t.name tn, a.wacc, a.bacc FROM games g JOIN tournaments t ON t.id=g.tournament_id LEFT JOIN analyses a ON a.game_id=g.id AND a.version=' . ANALYSIS_VERSION . ' WHERE (g.white=? OR g.black=?) AND g.human=1 AND g.result IS NOT NULL ORDER BY g.id DESC LIMIT 100', [$id, $id]);
    if ($gs) {
        $b .= '<section class="card scroll"><h2>' . ($p['is_human'] ? 'Parties' : 'Parties contre des joueurs humains') . '</h2>' . analysis_summary($id, $mine) . '<table><thead><tr><th></th><th>Adversaire</th><th class="n">Elo</th><th>Fin</th><th class="n">Coups</th><th class="n">Précision</th><th class="n">± Elo</th><th></th></tr></thead>';
        foreach ($gs as $g) { $w = (int) $g['white'] === $id; $o = row('SELECT * FROM players WHERE id=?', [$w ? $g['black'] : $g['white']]); $s = $w ? $g['result'] : 1 - $g['result']; $n = $g['moves'] === '' ? 0 : intdiv(substr_count($g['moves'], ' ') + 2, 2);
            $b .= '<tr><td><span class="res ' . ($s == 1 ? 'w">Gagné' : ($s == .5 ? 'd">Nulle' : 'l">Perdu')) . '</span></td><td>' . plink($o) . '</td><td class="n">' . ($w ? $g['belo'] : $g['welo']) . '</td><td>' . h($g['reason']) . ' <small class="mut">' . ($w ? 'avec les Blancs' : 'avec les Noirs') . '</small></td><td class="n">' . $n . '</td><td class="n">' . (($x = $w ? $g['wacc'] : $g['bacc']) === null ? '<span class="mut">–</span>' : percent($x)) . '</td><td class="n">' . delta($w ? $g['wdelta'] : $g['bdelta']) . '</td><td><a href="/partie/' . $g['id'] . '">' . ($mine && $g['wacc'] === null && $n ? 'Analyser' : 'Revoir') . '</a></td></tr>'; }
        $b .= '</table></section>';
    }
    page(pname($p), $b, '', '<script type="module" src="/assets/levels.js"></script>' . ($mine ? '<script type="module" src="/assets/profile.js"></script><script type="module" src="/assets/analyses.js"></script>' : ''));
}

const LEVEL_STEP = 25;
/** Répartition de tous les joueurs par niveau, par tranches de LEVEL_STEP points ; levels.js en trace la courbe. */
function levels_section(array $p, bool $mine): string {
    $elo = (int) $p['elo']; $bins = array_column(rows('SELECT elo/' . LEVEL_STEP . ' b, COUNT(*) n FROM players GROUP BY b'), 'n', 'b'); $total = array_sum($bins);
    $below = (int) val('SELECT COUNT(*) FROM players WHERE elo < ?', [$elo]); $pc = (int) floor(100 * $below / max(1, $total - 1));
    $median = (int) val('SELECT elo FROM players ORDER BY elo LIMIT 1 OFFSET ?', [intdiv($total, 2)]); $f = fn($n) => number_format($n, 0, ',', ' ');
    $who = $mine ? 'Vous êtes' : h(pname($p)) . ' est';
    $say = $who . ($pc < 1 ? ' tout en bas de la courbe' : ' au-dessus de ' . ($pc === 100 ? '<b>tous</b> les autres' : '<b>' . $pc . ' %</b> des') . ' joueurs') . ', avec ' . $f($elo) . ' Elo.';
    $data = ['step' => LEVEL_STEP, 'bins' => (object) $bins, 'elo' => $elo, 'name' => $mine ? 'Vous' : pname($p)];
    return '<section class="card"><h2>' . ($mine ? 'Mon niveau' : 'Niveau') . ' parmi les ' . $f($total) . ' joueurs</h2><p>' . $say . ' <span class="mut">La moitié des joueurs ont moins de ' . $f($median) . ' Elo.</span></p>'
        . '<div class="levels" id="levels" data-label="' . h('Courbe du nombre de joueurs selon leur Elo. ' . html_entity_decode(strip_tags($say), ENT_QUOTES)) . '" data-levels="' . h(json_encode($data)) . '"></div><p class="mut">Niveau Elo de gauche à droite. Plus la courbe est haute, plus il y a de joueurs à ce niveau.</p></section>';
}

function profile_form(array $p): string {
    return '<details class="card edit" id="edit"><summary>Modifier ma fiche</summary><form method="post" action="/fiche">' . csrf_field()
        . '<label for="bio">Ma bio</label><textarea id="bio" name="bio" rows="3" maxlength="' . BIO_MAX . '" placeholder="Quelques mots sur vous, votre style, vos objectifs…">' . h($p['bio']) . '</textarea><small class="mut" id="biocount">' . BIO_MAX . ' caractères maximum</small>'
        . '<fieldset><legend>Mon visage</legend><div class="faces" id="faces"><label><input type="radio" name="visage" value="" checked aria-label="Visage actuel">' . avatar($p, 76) . '</label></div><button type="button" class="btn alt" id="reroll">🎲 Tirer d\'autres visages</button> <span class="mut" id="facemsg" role="status"></span></fieldset>'
        . '<button class="btn">Enregistrer</button></form></details>';
}

function bar_html(string $id): string { return '<div class="pbar" id="' . $id . '"><div class="who"></div><div class="clock" role="timer">10:00</div></div>'; }
function data_tag(array $d): string { return '<script type="application/json" id="data">' . json_encode($d, JSON_HEX_TAG | JSON_HEX_AMP) . '</script>'; }

function play_page(array $me): void {
    $g = current_game($me['id']);
    if (!$g) redirect(($t = active_tournament($me['id'])) ? '/tournoi/' . $t['id'] : '/tournois');
    page('Partie en cours', '<div class="table"><div class="boardcol">' . bar_html('top') . '<div class="board" id="board" tabindex="0" aria-label="Échiquier"></div>' . bar_html('bot') . '</div><aside class="panel"><div class="phead" id="phead"></div><div class="opening" id="opening"></div><ol class="moves" id="moves"></ol><div class="msg" id="msg" role="status"></div><div class="ctl"><button class="btn alt zoom" id="zoom" aria-pressed="false">⛶ Zoom échiquier</button><button class="btn alt" id="draw">½ Nulle</button><button class="btn alt" id="resign">⚑ Abandon</button><button class="btn alt" id="flip" title="Retourner l\'échiquier" aria-label="Retourner l\'échiquier">⇅</button><button class="btn alt" id="sound" title="Son" aria-label="Son">🔊</button></div></aside></div><div class="modal" id="modal" hidden></div>', 'play', data_tag(game_state($g, $me['id'])) . '<script type="module" src="/assets/play.js"></script>');
}

function game_page(int $id): void {
    $g = row('SELECT * FROM games WHERE id=? AND human=1 AND result IS NOT NULL', [$id]) ?? throw new HttpError(404, 'Partie introuvable'); $me = me();
    $view = $me && (int) $g['black'] === $me['id'] ? (int) $g['black'] : (int) $g['white']; $s = game_state(['started' => 0] + $g, $view);
    [$k, $o] = $s['color'] === 'w' ? ['welo', 'belo'] : ['belo', 'welo']; $s['me']['elo'] = $g[$k]; $s['opp']['elo'] = $g[$o]; $s += ['result' => $g['result'], 'reason' => $g['reason'], 'report' => analysis_of($id), 'mine' => $me && $me['id'] === $view];
    page('Revoir la partie', '<div class="table"><div class="boardcol">' . bar_html('top') . '<div class="evalwrap"><div class="eval" id="eval" title="Évaluation de Stockfish"><i></i><span></span></div><div class="board" id="board" tabindex="0" aria-label="Échiquier"></div></div>' . bar_html('bot') . '</div><aside class="panel"><div class="phead" id="phead"></div><div class="opening" id="opening"></div><div class="evo" id="evo" hidden></div><div class="tabs" id="rtabs" role="group" aria-label="Affichage" hidden><button data-t="report" class="on">Bilan</button><button data-t="moves">Coups</button></div><div class="report" id="report" hidden></div><ol class="moves" id="moves"></ol><div class="msg" id="msg" role="status"></div><div class="ctl"><button class="btn alt" data-go="first" aria-label="Début">⏮</button><button class="btn alt" data-go="prev" aria-label="Coup précédent">◀</button><button class="btn alt" data-go="next" aria-label="Coup suivant">▶</button><button class="btn alt" data-go="last" aria-label="Fin">⏭</button><button class="btn alt" id="pgn">PGN</button></div></aside></div>', 'play', data_tag($s) . '<script type="module" src="/assets/replay.js"></script>');
}

function credits(): void {
    page('Crédits', '<h1>Crédits</h1><section class="card"><ul class="plain"><li><b>Stockfish 19</b> (version lite, via Stockfish.js de Nathan Rugg), licence GPL-3.0 : <a href="https://github.com/nmrugg/stockfish.js">code source</a></li><li><b>chess.js</b> de Jeff Hlywa, licence BSD-2</li><li><b>Pièces cburnett</b> de Colin M. L. Burnett, licence CC BY-SA 3.0</li><li><b>Portraits Avataaars</b> de Pablo Stanley, générés avec DiceBear (MIT)</li><li><b>flag-icons</b> de Panayiotis Lipiridis, licence MIT</li><li><b>Sons</b> de <a href="https://kenney.nl">Kenney</a> (Impact Sounds et Music Jingles), domaine public CC0</li></ul><p class="mut">Tous les joueurs du classement sont fictifs.</p></section>');
}
