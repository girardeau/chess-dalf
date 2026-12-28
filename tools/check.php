<?php
// Vérifie la génération et le déroulement de tournois : php tools/check.php
putenv('DATA_DIR=' . ($d = sys_get_temp_dir() . '/echecs-check-' . getmypid()));
require __DIR__ . '/../app/core.php'; require __DIR__ . '/../app/tournament.php';
$ok = function ($c, $m) { echo ($c ? 'ok   ' : 'ÉCHEC ') . $m . "\n"; if (!$c) $GLOBALS['bad'] = 1; };
$t0 = microtime(true); db(); printf("création du monde : %.2f s\n", microtime(true) - $t0);
$ok(val('SELECT COUNT(*) FROM players') == POPULATION, 'population'); $ok(val("SELECT COUNT(DISTINCT first||last) FROM players") == POPULATION, 'noms uniques');
$ok(val('SELECT COUNT(DISTINCT bio) FROM players') == POPULATION, 'bios uniques'); $r = row('SELECT MIN(elo) a, MAX(elo) b, AVG(elo) c FROM players'); echo json_encode($r), "\n";
$ok(val('SELECT COUNT(*) FROM players WHERE peak < elo') == 0, 'record jamais sous l\'Elo');
$ok(val('SELECT COUNT(*) FROM players WHERE games<>wins+draws+losses') == 0, 'bilans cohérents');
foreach (OFFERS as $k => $o) for ($rep = 0; $rep < 3; $rep++) {
    q("INSERT INTO players(first,country,avatar,elo,elo_prev,peak,strength,is_human) VALUES('T','fr','{}',?,?,?,0,1)", [$e = max($o[6], [300, 1100, 2600][$rep]), $e, $e]);
    $id = (int) db()->lastInsertId(); $me = row('SELECT * FROM players WHERE id=?', [$id]);
    $tid = tx(fn() => join_tournament($me, $k)); $n = 0; $t0 = microtime(true);
    while ($g = current_game($id)) { $n++; if ($rep === 2 && $n === 2) { tx(fn() => withdraw($me)); break; } tx(fn() => end_game($g, $id, [0.0, .5, 1.0][random_int(0, 2)], 'test')); if ($n > 20) break; }
    $t = row('SELECT * FROM tournaments WHERE id=?', [$tid]); $sum = val('SELECT SUM(score) FROM entries WHERE tournament_id=?', [$tid]);
    $dup = val('SELECT COUNT(*) FROM (SELECT MIN(white,black) a, MAX(white,black) b FROM games WHERE tournament_id=? AND black IS NOT NULL GROUP BY a,b HAVING COUNT(*)>1)', [$tid]);
    $exp = $rep === 2 ? $sum : $t['rounds'] * $t['players'] / 2;
    $ok($t['status'] === 'done' && $sum == $exp && !$dup && ($rep === 2 || $n == $t['rounds']), sprintf('%s, Elo %d : %d parties, %.2f s', $k, $e, $n, microtime(true) - $t0));
}
// Analyse : une partie terminée s'enregistre une fois bien formée, et seulement par son joueur.
$g = row("SELECT g.*, t.human_id h FROM games g JOIN tournaments t ON t.id=g.tournament_id WHERE g.human=1 AND g.result IS NOT NULL LIMIT 1"); q("UPDATE games SET moves='e2e4 e7e5' WHERE id=?", [$g['id']]); $h = ['id' => $g['h']];
$mv = ['k' => 'bon', 'cp' => 20, 'loss' => 2.5, 'best' => 'd2d4', 'sac' => 0, 'phase' => 0]; $in = ['id' => $g['id'], 'version' => ANALYSIS_VERSION, 'wacc' => 90, 'bacc' => 80.5, 'moves' => [$mv, $mv]];
$fails = function ($me, $in) { try { save_analysis($me, $in); return false; } catch (HttpError) { return true; } };
$ok($fails($h, ['moves' => [$mv]] + $in) && $fails($h, ['moves' => [$mv, ['k' => 'x'] + $mv]] + $in) && $fails(['id' => 1], $in), 'analyse mal formée ou d\'un autre joueur refusée');
$n = pending_analyses($g['h']); save_analysis($h, $in); $ok($n === 1 && pending_analyses($g['h']) === 0 && count(analysis_of($g['id'])['moves']) === 2, 'analyse enregistrée');
printf("semaine %d, base %.1f Mo\n", week(), filesize($d . '/echecs.sqlite') / 1e6);
foreach (rows('SELECT * FROM players WHERE is_human=0 ORDER BY RANDOM() LIMIT 6') as $p) echo pname($p), " ({$p['country']}, {$p['elo']}, {$p['style']}) ", str_replace("\n", ' / ', $p['bio']), "\n";
array_map('unlink', glob("$d/*")); rmdir($d); exit($GLOBALS['bad'] ?? 0);
