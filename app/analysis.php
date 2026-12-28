<?php
declare(strict_types=1);

const ANALYSIS_VERSION = 1; // identique à VERSION dans public/assets/review.js
const MOVE_KINDS = ['genie', 'critique', 'meilleur', 'excellent', 'bon', 'theorie', 'force', 'approximation', 'erreur', 'manque', 'gaffe'];

// moves : un objet JSON par demi-coup {k: classe, cp: évaluation après le coup vue des Blancs, loss: % de chances de gain perdus, best: meilleur coup, sac: 0|1, phase: 0|1|2}
const ANALYSIS_SCHEMA = 'CREATE TABLE IF NOT EXISTS analyses(game_id INTEGER PRIMARY KEY REFERENCES games(id), version INTEGER NOT NULL, wacc REAL, bacc REAL, moves TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)';

/** Analyse à jour d'une partie, ou null. */
function analysis_of(int $game): ?array {
    $a = row('SELECT * FROM analyses WHERE game_id=? AND version=?', [$game, ANALYSIS_VERSION]);
    return $a ? ['wacc' => $a['wacc'], 'bacc' => $a['bacc'], 'moves' => json_decode($a['moves'], true)] : null;
}

const PENDING = 'FROM games g JOIN tournaments t ON t.id=g.tournament_id LEFT JOIN analyses a ON a.game_id=g.id AND a.version=' . ANALYSIS_VERSION . " WHERE t.human_id=? AND g.human=1 AND g.result IS NOT NULL AND g.moves<>'' AND a.game_id IS NULL";
/** Parties terminées de ce joueur humain qui attendent une analyse. */
function pending_analyses(int $pid): int { return (int) val('SELECT COUNT(*) ' . PENDING, [$pid]); }
function next_analysis(int $pid): array {
    return ['game' => row('SELECT g.id, g.moves, g.reason ' . PENDING . ' ORDER BY g.id DESC LIMIT 1', [$pid]), 'left' => pending_analyses($pid)];
}

/** Enregistre l'analyse calculée par le navigateur du joueur, après contrôle de sa forme. */
function save_analysis(array $me, array $in): void {
    $bad = fn() => new HttpError(400, 'Analyse invalide.');
    $g = row('SELECT g.* FROM games g JOIN tournaments t ON t.id=g.tournament_id WHERE g.id=? AND g.human=1 AND g.result IS NOT NULL AND t.human_id=?', [(int) ($in['id'] ?? 0), $me['id']]) ?? throw new HttpError(404, 'Partie inconnue.');
    if (($in['version'] ?? null) !== ANALYSIS_VERSION) throw new HttpError(409, 'Le jeu a été mis à jour, rechargez la page.');
    $moves = $in['moves'] ?? null; $out = [];
    if ($g['moves'] === '' || !is_array($moves) || !array_is_list($moves) || count($moves) !== substr_count($g['moves'], ' ') + 1) throw $bad();
    $num = fn($v, $lo, $hi) => (is_int($v) || is_float($v)) && $v >= $lo && $v <= $hi ? $v : throw $bad();
    foreach ($moves as $m) {
        if (!is_array($m) || !in_array($m['k'] ?? null, MOVE_KINDS, true) || !is_string($m['best'] ?? null) || !preg_match('~^[a-h][1-8][a-h][1-8][qrbn]?$~D', $m['best'])) throw $bad();
        $out[] = ['k' => $m['k'], 'cp' => (int) $num($m['cp'] ?? null, -3000, 3000), 'loss' => round($num($m['loss'] ?? null, 0, 100), 1), 'best' => $m['best'], 'sac' => (int) $num($m['sac'] ?? null, 0, 1), 'phase' => (int) $num($m['phase'] ?? null, 0, 2)];
    }
    $acc = fn($k) => ($in[$k] ?? null) === null ? null : (float) $num($in[$k], 0, 100);
    q('INSERT OR REPLACE INTO analyses(game_id, version, wacc, bacc, moves) VALUES(?,?,?,?,?)', [$g['id'], ANALYSIS_VERSION, $acc('wacc'), $acc('bacc'), json_encode($out)]);
}

function api_analysis(array $me, bool $next): void {
    header('Content-Type: application/json'); session_write_close();
    if ($next) { echo json_encode(next_analysis($me['id'])); return; }
    $in = json_decode(file_get_contents('php://input') ?: '', true);
    save_analysis($me, is_array($in) ? $in : []); echo '{"ok":1}';
}

function percent($v): string { return number_format((float) $v, 1, ',', ' ') . ' %'; }
/** Résumé au-dessus du tableau des parties : précision moyenne et bouton pour analyser celles qui restent. */
function analysis_summary(int $pid, bool $mine): string {
    $r = row('SELECT COUNT(*) n, AVG(CASE WHEN g.white=? THEN a.wacc ELSE a.bacc END) m FROM analyses a JOIN games g ON g.id=a.game_id WHERE a.version=? AND (g.white=? OR g.black=?)', [$pid, ANALYSIS_VERSION, $pid, $pid]);
    $n = $mine ? pending_analyses($pid) : 0;
    $b = $r['n'] ? '<span>Précision moyenne <b>' . percent($r['m']) . '</b> <span class="mut">sur ' . $r['n'] . ' partie' . ($r['n'] > 1 ? 's' : '') . ' analysée' . ($r['n'] > 1 ? 's' : '') . '</span></span>' : '';
    if ($n) $b .= '<button class="btn" id="analyseall">' . ($n > 1 ? "Analyser les $n parties restantes" : 'Analyser la partie restante') . '</button><span class="mut" id="analysemsg" role="status"></span>';
    return $b ? '<p class="row anbar">' . $b . '</p>' : '';
}
