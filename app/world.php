<?php
declare(strict_types=1);

function install_world(): void {
    $pdo = db();
    $pdo->exec(<<<SQL
    CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT);
    INSERT INTO meta VALUES('week','0');
    CREATE TABLE players(
      id INTEGER PRIMARY KEY, first TEXT NOT NULL, last TEXT NOT NULL DEFAULT '', country TEXT NOT NULL, gender TEXT NOT NULL DEFAULT 'm',
      birth INTEGER NOT NULL DEFAULT 1990, is_human INTEGER NOT NULL DEFAULT 0, style TEXT NOT NULL DEFAULT 'universel', avatar TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '',
      elo INTEGER NOT NULL, elo_prev INTEGER NOT NULL, peak INTEGER NOT NULL, strength REAL NOT NULL,
      games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX i_elo ON players(elo); CREATE INDEX i_elop ON players(elo_prev);
    CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, player_id INTEGER NOT NULL REFERENCES players(id), created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE tournaments(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, format TEXT NOT NULL, rounds INTEGER NOT NULL, round INTEGER NOT NULL DEFAULT 0, players INTEGER NOT NULL,
      avg_elo INTEGER NOT NULL, week INTEGER NOT NULL, status TEXT NOT NULL, human_id INTEGER, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX i_t ON tournaments(human_id, status); CREATE INDEX i_tw ON tournaments(week);
    CREATE TABLE entries(
      tournament_id INTEGER NOT NULL REFERENCES tournaments(id), player_id INTEGER NOT NULL REFERENCES players(id), score REAL NOT NULL DEFAULT 0, tb REAL NOT NULL DEFAULT 0,
      rank INTEGER, elo_before INTEGER NOT NULL, elo_after INTEGER NOT NULL, withdrawn INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(tournament_id, player_id)) WITHOUT ROWID;
    CREATE INDEX i_ep ON entries(player_id);
    CREATE TABLE games(
      id INTEGER PRIMARY KEY, tournament_id INTEGER NOT NULL REFERENCES tournaments(id), round INTEGER NOT NULL, white INTEGER NOT NULL, black INTEGER, human INTEGER NOT NULL DEFAULT 0,
      result REAL, reason TEXT, moves TEXT NOT NULL DEFAULT '', wclock INTEGER, bclock INTEGER, started INTEGER, moved INTEGER, welo INTEGER, belo INTEGER, wdelta INTEGER, bdelta INTEGER);
    CREATE INDEX i_gt ON games(tournament_id, round); CREATE INDEX i_gw ON games(white); CREATE INDEX i_gb ON games(black);
    CREATE TABLE elo_history(player_id INTEGER NOT NULL, week INTEGER NOT NULL, elo INTEGER NOT NULL, rank INTEGER NOT NULL, PRIMARY KEY(player_id, week)) WITHOUT ROWID;
    SQL);
    mt_srand(20261228);
    generate_players(POPULATION);
    snapshot(array_column(rows('SELECT id FROM players'), 'id'), 0);
    for ($i = 0; $i < 6; $i++) world_tick(); // un peu de passé pour que le classement vive dès le premier jour
    mt_srand();
}

function pick(array $a) { return $a[mt_rand(0, count($a) - 1)]; }
function pick_weighted(array $w) { $r = mt_rand(1, array_sum($w)); foreach ($w as $k => $n) if (($r -= $n) <= 0) return $k; }
function interp(array $tab, float $x): float {
    for ($i = 1; $i < count($tab); $i++) if ($x <= $tab[$i][0]) { [$a, $b] = $tab[$i - 1]; [$c, $d] = $tab[$i]; return $b + ($d - $b) * ($x - $a) / ($c - $a); }
    return end($tab)[1];
}

function generate_players(int $n): void {
    $dist = [[0,300],[.05,500],[.2,800],[.4,1080],[.6,1330],[.8,1660],[.92,2000],[.97,2250],[.99,2450],[.998,2600],[1,2700]];
    $weights = array_map(fn($c) => $c[1], COUNTRIES);
    $styleW = array_map(fn($s) => $s[3], STYLES);
    $pools = [];
    foreach (POOLS as $k => $p) $pools[$k] = array_map(fn($s) => explode(',', $s), $p);
    $ins = db()->prepare('INSERT INTO players(first,last,country,gender,birth,style,avatar,bio,elo,elo_prev,peak,strength,games,wins,draws,losses) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    $seen = []; $bios = []; $year = (int) date('Y');
    for ($i = 0; $i < $n; $i++) {
        $elo = (int) round(interp($dist, $i / ($n - 1)));
        do {
            $c = pick_weighted($weights); [$country,, $pk, $cities] = COUNTRIES[$c]; $pool = $pools[$pk];
            $g = mt_rand(1, 100) <= 36 ? 'f' : 'm';
            $first = pick($pool[$g === 'm' ? 0 : 1]); $last = pick($pool[2]);
            if ($g === 'f') $last = match ($pk) {
                'ru', 'az' => preg_match('/(ov|ev|in|iov|iev)$/u', $last) ? $last . 'a' : $last,
                'pl' => preg_replace('/(sk|ck)i$/u', '$1a', $last),
                'cz' => preg_match('/ý$/u', $last) ? preg_replace('/ý$/u', 'á', $last) : preg_replace('/(e([kc])|a|)$/u', '$2ová', $last, 1),
                default => $last };
            $name = "$first $last";
        } while (isset($seen[$name]));
        $seen[$name] = 1;
        // Les plus forts sont surtout adultes ; les petits Elo comptent beaucoup d'enfants et de retraités.
        $age = $elo >= 2300 ? mt_rand(16, 52) : ($elo >= 1600 ? mt_rand(13, 70) : (mt_rand(1, 100) <= 30 ? mt_rand(8, 17) : mt_rand(18, 82)));
        $style = pick_weighted($styleW);
        do { $bio = make_bio($g, $age, $elo, $style, pick(explode(',', $cities))); } while (isset($bios[$bio]));
        $bios[$bio] = 1;
        $games = (int) round(max(5, min($age - 6, 45)) * mt_rand(4, 22) * (0.4 + $elo / 2000));
        $draws = (int) round($games * (0.05 + 0.3 * $elo / 2700)); $wins = (int) round(($games - $draws) * mt_rand(440, 560) / 1000);
        $strength = max(300, min(2720, $elo + mt_rand(-60, 60)));
        $ins->execute([$first, $last, $c, $g, $year - $age, $style, make_avatar($g, $age, $pool), $bio, $elo, $elo, $elo + mt_rand(0, $age > 50 ? 140 : 40), $strength, $games, $wins, $draws, $games - $wins - $draws]);
    }
}

function make_bio(string $g, int $age, int $elo, string $style, string $city): string {
    $f = $g === 'f';
    $who = match (true) {
        $age < 11 => $f ? 'Écolière' : 'Écolier', $age < 15 => $f ? 'Collégienne' : 'Collégien', $age < 18 => $f ? 'Lycéenne' : 'Lycéen',
        $elo >= 2500 => $f ? 'Joueuse professionnelle' : 'Joueur professionnel',
        $elo >= 2200 && mt_rand(0, 2) > 0 => $f ? 'Entraîneuse d\'échecs' : 'Entraîneur d\'échecs',
        $age < 24 && mt_rand(0, 3) > 0 => $f ? 'Étudiante' : 'Étudiant',
        default => (function () use ($f, $age) { $j = explode('|', pick(JOBS))[$f ? 1 : 0]; return $age >= 65 ? ($f ? 'Ancienne ' : 'Ancien ') . $j : mb_strtoupper(mb_substr($j, 0, 1)) . mb_substr($j, 1); })(),
    };
    $o = strtr(pick(BIO_ORIGIN), ['{parent}' => pick(PARENTS), '{e}' => $f ? 'e' : '']);
    return "$who à $city, $o.\n" . pick(BIO_STYLE[$style]);
}

/** Traits du portrait, dessiné ensuite par le navigateur (rien à stocker sur disque). */
function make_avatar(string $g, int $age, array $pool): string {
    $f = $g === 'f';
    $hair = $age >= 68 || ($age >= 55 && mt_rand(0, 1)) ? pick(['e8e1e1', 'ecdcbf', 'e8e1e1']) : pick($pool[4]);
    $top = $f ? pick(['bob','bun','curly','curvy','longButNotTooLong','miaWallace','straight01','straight02','straightAndStrand','bigHair','frizzle'])
              : ($age >= 55 && mt_rand(0, 2) ? pick(['sides','sides','theCaesar','shortFlat']) : pick(['shortCurly','shortFlat','shortRound','shortWaved','theCaesar','theCaesarAndSidePart','shaggy','dreads01','shortFlat','shortWaved','shaggyMullet','frizzle']));
    $o = ['top' => $top, 'skinColor' => pick($pool[3]), 'hairColor' => $hair,
        'clothing' => pick($age < 18 ? ['hoodie','graphicShirt','shirtCrewNeck','overall'] : ['blazerAndShirt','blazerAndSweater','collarAndSweater','hoodie','shirtCrewNeck','shirtVNeck','shirtScoopNeck']),
        'clothesColor' => pick(['262e33','5199e4','25557c','929598','3c4f5c','b1e2ff','a7ffc4','ffafb9','ff5c5c','e6e6e6']),
        'eyes' => pick(['default','default','happy','side','squint','default']), 'eyebrows' => pick(['default','defaultNatural','flatNatural','raisedExcitedNatural','upDownNatural','raisedExcited']),
        'mouth' => pick(['default','smile','twinkle','serious','smile','default']), 'backgroundColor' => pick(['b6c8a4','c9b79c','9fb7c9','d0a9a0','b7a9c9','a3c4bc','d6c58f','a9a9a4'])];
    if (!$f && $age > 20 && mt_rand(1, 100) <= 38) { $o['facialHair'] = pick(['beardLight','beardMedium','beardMajestic','moustacheFancy','moustacheMagnum','beardLight']); $o['facialHairColor'] = $hair; }
    if (mt_rand(1, 100) <= ($age > 45 ? 45 : 20)) { $o['accessories'] = pick(['prescription01','prescription02','round','prescription02']); $o['accessoriesColor'] = pick(['262e33','3c4f5c','25557c']); }
    return json_encode($o);
}

// ---------- Appariements ----------
/** Système suisse. $ps : id => [score, elo, opp[id=>1], bye]. Rend [[a,b]…] et l'exempt éventuel. */
function pair_swiss(array $ps): array {
    uksort($ps, fn($a, $b) => [$ps[$b]['score'], $ps[$b]['elo'], $a] <=> [$ps[$a]['score'], $ps[$a]['elo'], $b]);
    $ids = array_keys($ps); $bye = null;
    if (count($ids) % 2) {
        foreach (array_reverse($ids) as $id) if (empty($ps[$id]['bye'])) { $bye = $id; break; }
        $bye ??= end($ids);
        $ids = array_values(array_diff($ids, [$bye]));
    }
    $budget = 20000;
    $solve = function (array $left) use (&$solve, $ps, &$budget): ?array {
        if (!$left) return [];
        $a = array_shift($left); $group = 0;
        foreach ($left as $b) if ($ps[$b]['score'] == $ps[$a]['score']) $group++;
        // Dans un même groupe de points, le premier de la moitié haute rencontre le premier de la moitié basse.
        $half = intdiv($group, 2); $order = array_merge(array_slice($left, $half, $group - $half), array_reverse(array_slice($left, 0, $half)), array_slice($left, $group));
        foreach ($order as $b) {
            if (isset($ps[$a]['opp'][$b])) continue;
            if (--$budget < 0) return null;
            $rest = $solve(array_values(array_diff($left, [$b])));
            if ($rest !== null) return [[$a, $b], ...$rest];
        }
        return null;
    };
    $pairs = $solve($ids) ?? array_chunk($ids, 2);
    return [$pairs, $bye];
}
/** Toutes rondes (méthode du cercle), ronde 1..n-1, n pair. */
function pair_round_robin(array $ids, int $round): array {
    sort($ids); $n = count($ids); $fix = array_pop($ids); $m = $n - 1; $out = [];
    $at = fn($i) => $ids[(($i + $round) % $m + $m) % $m];
    $out[] = [$fix, $at(0)];
    for ($i = 1; $i < $n / 2; $i++) $out[] = [$at($i), $at(-$i)];
    return $out;
}

// ---------- Vie du circuit ----------
function snapshot(array $ids, int $week): void {
    $rank = []; $i = 0; $prev = null; $r = 0;
    foreach (rows('SELECT id, elo FROM players ORDER BY elo DESC') as $p) { $i++; if ($p['elo'] !== $prev) { $r = $i; $prev = $p['elo']; } $rank[$p['id']] = [$p['elo'], $r]; }
    $ins = db()->prepare('INSERT OR REPLACE INTO elo_history VALUES(?,?,?,?)');
    foreach ($ids as $id) $ins->execute([$id, $week, $rank[$id][0], $rank[$id][1]]);
}

/** Une semaine passe : ~40 tournois entre joueurs fictifs, sans garder le détail de leurs parties. */
function world_tick(): void {
    $w = week() + 1;
    q("UPDATE meta SET v=? WHERE k='week'", [(string) $w]);
    q('UPDATE players SET elo_prev = elo');
    $all = rows('SELECT id, elo, peak, strength, birth, games, is_human FROM players WHERE is_human = 0 ORDER BY elo');
    $n = count($all); $used = []; $touched = array_column(rows('SELECT id FROM players WHERE is_human = 1'), 'id');
    // Les fictifs engagés dans un tournoi en cours avec un humain ne jouent pas ailleurs.
    foreach (rows("SELECT e.player_id FROM entries e JOIN tournaments t ON t.id=e.tournament_id WHERE t.status='open'") as $e) $used[$e['player_id']] = 1;
    $insT = db()->prepare("INSERT INTO tournaments(name,format,rounds,round,players,avg_elo,week,status) VALUES(?,'suisse',5,5,16,?,?,'done')");
    $insE = db()->prepare('INSERT INTO entries VALUES(?,?,?,?,?,?,?,0)');
        $year = (int) date('Y');
    for ($t = 0; $t < 40; $t++) {
        $start = $t === 0 ? $n - 40 : mt_rand(0, $n - 80); $width = $t === 0 ? 39 : 79; $f = [];
        for ($try = 0; count($f) < 16 && $try < 400; $try++) { $p = $all[$start + mt_rand(0, $width)]; if (isset($used[$p['id']])) continue; $used[$p['id']] = 1; $f[$p['id']] = $p + ['score' => 0, 'opp' => [], 'd' => 0.0, 'w' => 0, 'n' => 0, 'l' => 0]; }
        if (count($f) < 16) continue;
        for ($r = 1; $r <= 5; $r++) foreach (pair_swiss($f)[0] as [$a, $b]) {
            $s = simulate_result($f[$a]['strength'], $f[$b]['strength']); $e = expected($f[$a]['elo'], $f[$b]['elo']);
            foreach ([[$a, $b, $s, $e], [$b, $a, 1 - $s, 1 - $e]] as [$x, $y, $sx, $ex]) { $f[$x]['score'] += $sx; $f[$x]['opp'][$y] = 1; $f[$x]['d'] += k_factor($f[$x]) * ($sx - $ex); $f[$x][$sx == 1 ? 'w' : ($sx == .5 ? 'n' : 'l')]++; }
        }
        foreach ($f as $id => $p) $f[$id]['tb'] = array_sum(array_map(fn($o) => $f[$o]['score'], array_keys($p['opp'])));
        uasort($f, fn($a, $b) => [$b['score'], $b['tb'], $b['elo']] <=> [$a['score'], $a['tb'], $a['elo']]);
        $avg = (int) round(array_sum(array_column($f, 'elo')) / 16);
        $insT->execute([($t === 0 ? 'Masters de ' : ($avg > 2000 ? 'Open magistral de ' : pick(['Open de ', 'Tournoi de ', 'Coupe de ']))) . TOURNEY_CITIES[($w * 7 + $t * 5) % count(TOURNEY_CITIES)], $avg, $w]);
        $tid = (int) db()->lastInsertId(); $rk = 0;
        foreach ($f as $id => $p) {
            $new = max(100, $p['elo'] + (int) round($p['d'])); $age = $year - $p['birth'];
            $drift = ($age < 20 ? 5 : ($age > 60 ? -2.5 : 0)) + mt_rand(-80, 80) / 10;
            $insE->execute([$tid, $id, $p['score'], $p['tb'], ++$rk, $p['elo'], $new]);
            q('UPDATE players SET elo=?, peak=MAX(peak,?), strength=?, games=games+?, wins=wins+?, draws=draws+?, losses=losses+? WHERE id=?', [$new, $new, max(300, min(2760, $p['strength'] + $drift)), 5, $p['w'], $p['n'], $p['l'], $id]);
            $touched[] = $id;
        }
    }
    snapshot($touched, $w);
}
