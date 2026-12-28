<?php
declare(strict_types=1);
require_once __DIR__ . '/world.php';

// clé => [nom, format, joueurs, rondes, écart bas, écart haut, Elo minimum requis, description]
const OFFERS = [
  'express' => ['Rapide express', 'suisse', 8, 3, -150, 150, 0, 'Trois parties, idéal pour une soirée.'],
  'club'    => ['Tournoi de club', 'suisse', 16, 5, -200, 150, 0, 'Des adversaires de votre niveau.'],
  'ligue'   => ['Ligue fermée', 'toutes rondes', 8, 7, -120, 120, 0, 'Vous rencontrez chacun des sept autres.'],
  'defi'    => ['Challenge', 'suisse', 16, 5, 50, 350, 0, 'Plus fort que vous : peu à perdre, beaucoup à gagner.'],
  'open'    => ['Grand open', 'suisse', 32, 6, -400, 600, 0, 'Trente-deux joueurs, tous niveaux mêlés.'],
  'regional'=> ['Championnat régional', 'suisse', 32, 6, -150, 250, 1200, 'Réservé aux compétiteurs.'],
  'masters' => ['Tournoi des maîtres', 'toutes rondes', 8, 7, -100, 250, 2000, 'Sur invitation, à partir de 2000.'],
  'elite'   => ['Super tournoi', 'toutes rondes', 10, 9, 0, 400, 2400, 'La table des meilleurs mondiaux.'],
];

function offers(array $me): array {
    $out = []; $i = 0;
    foreach (OFFERS as $k => $o) {
        $city = TOURNEY_CITIES[crc32($me['id'] . '-' . week() . '-' . $k) % count(TOURNEY_CITIES)];
        // Aux extrêmes de l'échelle, la fourchette se cale sur les joueurs qui existent.
        $lo = max(100, min($me['elo'] + $o[4], 2350)); $hi = max(520, min(2900, $me['elo'] + $o[5]));
        $out[$k] = ['key' => $k, 'name' => $o[0] . ' de ' . $city, 'kind' => $o[0], 'format' => $o[1], 'players' => $o[2], 'rounds' => $o[3], 'lo' => $lo, 'hi' => $hi, 'min' => $o[6], 'text' => $o[7], 'locked' => $me['elo'] < $o[6]];
    }
    return $out;
}
function active_tournament(int $pid): ?array { return row("SELECT * FROM tournaments WHERE human_id=? AND status='open'", [$pid]); }

function join_tournament(array $me, string $key): int {
    $o = offers($me)[$key] ?? throw new HttpError(404, 'Tournoi inconnu.');
    if ($o['locked']) throw new HttpError(403, 'Il faut ' . $o['min'] . ' Elo pour ce tournoi.');
    if ($t = active_tournament($me['id'])) return (int) $t['id'];
    $busy = "id NOT IN (SELECT e.player_id FROM entries e JOIN tournaments t ON t.id=e.tournament_id WHERE t.status='open')";
    $need = $o['players'] - 1;
    $f = rows("SELECT id, elo FROM players WHERE is_human=0 AND elo BETWEEN ? AND ? AND $busy ORDER BY RANDOM() LIMIT $need", [$o['lo'], $o['hi']]);
    if (count($f) < $need) $f = rows("SELECT id, elo FROM players WHERE is_human=0 AND $busy ORDER BY ABS(elo - ?) LIMIT $need", [$me['elo']]);
    $f[] = ['id' => $me['id'], 'elo' => $me['elo']];
    q("INSERT INTO tournaments(name,format,rounds,players,avg_elo,week,status,human_id) VALUES(?,?,?,?,?,?,'open',?)",
      [$o['name'], $o['format'], $o['rounds'], $o['players'], (int) round(array_sum(array_column($f, 'elo')) / count($f)), week() + 1, $me['id']]);
    $tid = (int) db()->lastInsertId();
    foreach ($f as $p) q('INSERT INTO entries(tournament_id,player_id,elo_before,elo_after) VALUES(?,?,?,?)', [$tid, $p['id'], $p['elo'], $p['elo']]);
    next_round($tid);
    return $tid;
}

/** Crée la ronde suivante, ou clôt le tournoi. Sans humain à attendre, enchaîne jusqu'au bout. */
function next_round(int $tid): void {
    while (true) {
        $t = row('SELECT * FROM tournaments WHERE id=?', [$tid]);
        if ($t['round'] >= $t['rounds']) { finish($t); return; }
        $r = $t['round'] + 1; q('UPDATE tournaments SET round=? WHERE id=?', [$r, $tid]);
        $ps = []; $out = [];
        foreach (rows('SELECT e.*, p.elo FROM entries e JOIN players p ON p.id=e.player_id WHERE tournament_id=?', [$tid]) as $e) {
            $ps[$e['player_id']] = ['score' => $e['score'], 'elo' => $e['elo'], 'opp' => [], 'bye' => false];
            if ($e['withdrawn']) $out[$e['player_id']] = 1;
        }
        foreach (rows('SELECT white, black FROM games WHERE tournament_id=?', [$tid]) as $g) {
            if ($g['black'] === null) $ps[$g['white']]['bye'] = true;
            else { $ps[$g['white']]['opp'][$g['black']] = 1; $ps[$g['black']]['opp'][$g['white']] = 1; }
        }
        $byes = [];
        if ($t['format'] === 'suisse') { [$pairs, $bye] = pair_swiss(array_diff_key($ps, $out)); if ($bye) $byes[] = $bye; }
        else {
            $pairs = [];
            foreach (pair_round_robin(array_keys($ps), $r) as [$a, $b])
                if (isset($out[$a])) $byes[] = $b; elseif (isset($out[$b])) $byes[] = $a; else $pairs[] = [$a, $b];
        }
        $waiting = false;
        foreach ($pairs as [$a, $b]) {
            if (random_int(0, 1)) [$a, $b] = [$b, $a]; // couleurs tirées au sort
            $human = (int) ($a === (int) $t['human_id'] || $b === (int) $t['human_id']);
            q('INSERT INTO games(tournament_id,round,white,black,human,wclock,bclock) VALUES(?,?,?,?,?,?,?)', [$tid, $r, $a, $b, $human, GAME_MS, GAME_MS]);
            $waiting = $waiting || $human;
        }
        foreach ($byes as $id) { q("INSERT INTO games(tournament_id,round,white,result,reason) VALUES(?,?,?,1,'exempt')", [$tid, $r, $id]); q('UPDATE entries SET score=score+1 WHERE tournament_id=? AND player_id=?', [$tid, $id]); }
        if ($waiting) return;
        simulate_round($tid, $r);
    }
}

function simulate_round(int $tid, int $r): void {
    foreach (rows('SELECT g.*, a.strength sa, b.strength sb FROM games g JOIN players a ON a.id=g.white JOIN players b ON b.id=g.black WHERE tournament_id=? AND round=? AND result IS NULL AND human=0', [$tid, $r]) as $g)
        settle($g, simulate_result($g['sa'] + 15, $g['sb'] - 15), 'simulée');
}

/** Enregistre un résultat (point de vue des Blancs) et met à jour Elo, bilans et scores. */
function settle(array $g, float $res, string $reason): array {
    $w = row('SELECT * FROM players WHERE id=?', [$g['white']]); $b = row('SELECT * FROM players WHERE id=?', [$g['black']]);
    $e = expected($w['elo'], $b['elo']);
    $dw = (int) round(k_factor($w) * ($res - $e)); $db = (int) round(k_factor($b) * ($e - $res));
    q('UPDATE games SET result=?, reason=?, welo=?, belo=?, wdelta=?, bdelta=? WHERE id=?', [$res, $reason, $w['elo'], $b['elo'], $dw, $db, $g['id']]);
    foreach ([[$w, $dw, $res], [$b, $db, 1 - $res]] as [$p, $d, $s]) {
        $new = max(100, $p['elo'] + $d);
        q('UPDATE players SET elo=?, peak=MAX(peak,?), games=games+1, wins=wins+?, draws=draws+?, losses=losses+? WHERE id=?', [$new, $new, (int) ($s == 1), (int) ($s == .5), (int) ($s == 0), $p['id']]);
        q('UPDATE entries SET score=score+?, elo_after=? WHERE tournament_id=? AND player_id=?', [$s, $new, $g['tournament_id'], $p['id']]);
    }
    return [$dw, $db];
}

function standings(int $tid): array {
    $s = []; foreach (rows('SELECT e.*, p.first, p.last, p.country, p.avatar, p.style, p.elo, p.is_human, p.id FROM entries e JOIN players p ON p.id=e.player_id WHERE tournament_id=?', [$tid]) as $e) $s[$e['player_id']] = $e;
    if (reset($s)['rank'] === null) {
        foreach ($s as $id => $_) $s[$id]['tb'] = 0.0;
        foreach (rows('SELECT white, black FROM games WHERE tournament_id=? AND result IS NOT NULL AND black IS NOT NULL', [$tid]) as $g) { $s[$g['white']]['tb'] += $s[$g['black']]['score']; $s[$g['black']]['tb'] += $s[$g['white']]['score']; }
        uasort($s, fn($a, $b) => [$b['score'], $b['tb'], $b['elo_before']] <=> [$a['score'], $a['tb'], $a['elo_before']]);
        $i = 0; foreach ($s as $id => $_) $s[$id]['rank'] = ++$i;
    } else uasort($s, fn($a, $b) => $a['rank'] <=> $b['rank']);
    return $s;
}

function finish(array $t): void {
    foreach (standings((int) $t['id']) as $id => $e) q('UPDATE entries SET rank=?, tb=? WHERE tournament_id=? AND player_id=?', [$e['rank'], $e['tb'], $t['id'], $id]);
    q("UPDATE tournaments SET status='done' WHERE id=?", [$t['id']]);
    $ids = array_column(rows('SELECT player_id FROM entries WHERE tournament_id=?', [$t['id']]), 'player_id');
    world_tick();
    // La variation affichée « cette semaine » part de l'Elo d'avant le tournoi.
    q('UPDATE players SET elo_prev = (SELECT elo_before FROM entries e WHERE e.tournament_id=? AND e.player_id=players.id) WHERE id IN (SELECT player_id FROM entries WHERE tournament_id=?)', [$t['id'], $t['id']]);
    snapshot($ids, week());
}

function withdraw(array $me): ?int {
    $t = active_tournament($me['id']); if (!$t) return null;
    q('UPDATE entries SET withdrawn=1 WHERE tournament_id=? AND player_id=?', [$t['id'], $me['id']]);
    if ($g = row('SELECT * FROM games WHERE tournament_id=? AND human=1 AND result IS NULL', [$t['id']])) end_game($g, $me['id'], (int) $g['white'] === $me['id'] ? 0.0 : 1.0, 'abandon');
    return (int) $t['id'];
}

function end_game(array $g, int $me, float $res, string $reason): void {
    settle($g, $res, $reason);
    simulate_round((int) $g['tournament_id'], (int) $g['round']);
    next_round((int) $g['tournament_id']);
}

/** La partie à jouer maintenant pour cet humain. */
function current_game(int $pid): ?array { return row('SELECT g.* FROM games g JOIN tournaments t ON t.id=g.tournament_id WHERE t.human_id=? AND t.status=\'open\' AND g.human=1 AND g.result IS NULL', [$pid]); }

function game_state(array $g, int $me): array {
    $white = (int) $g['white'] === $me; $n = $g['moves'] === '' ? 0 : substr_count($g['moves'], ' ') + 1;
    $wc = (int) $g['wclock']; $bc = (int) $g['bclock'];
    $myTurn = ($n % 2 === 0) === $white;
    // La pendule humaine continue de tourner si l'onglet est fermé pendant son tour.
    if ($g['started'] && $myTurn) { $el = (int) (microtime(true) * 1000) - (int) $g['moved']; if ($white) $wc = max(0, $wc - $el); else $bc = max(0, $bc - $el); }
    $p = fn($id) => (function ($x) { return ['id' => $x['id'], 'name' => pname($x), 'elo' => $x['elo'], 'title' => title_of($x['elo']), 'country' => $x['country'], 'avatar' => json_decode($x['avatar']), 'photo' => is_file(data_dir() . '/photos/' . $x['id'] . '.jpg'), 'style' => $x['style'], 'styleName' => STYLES[$x['style']][0], 'strength' => (int) round($x['strength']), 'bio' => $x['bio']]; })(row('SELECT * FROM players WHERE id=?', [$id]));
    $t = row('SELECT * FROM tournaments WHERE id=?', [$g['tournament_id']]);
    return ['id' => $g['id'], 'color' => $white ? 'w' : 'b', 'moves' => $g['moves'], 'wclock' => $wc, 'bclock' => $bc, 'started' => (bool) $g['started'], 'me' => $p($me), 'opp' => $p($white ? $g['black'] : $g['white']), 'tournament' => ['id' => $t['id'], 'name' => $t['name'], 'round' => $g['round'], 'rounds' => $t['rounds']]];
}
