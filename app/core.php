<?php
declare(strict_types=1);
require __DIR__ . '/data.php';
require __DIR__ . '/analysis.php';

const POPULATION = 8000;
const GAME_MS = 600000; // 10 minutes par joueur

function data_dir(): string {
    // Sur Railway, un volume monté est annoncé par RAILWAY_VOLUME_MOUNT_PATH.
    return rtrim(getenv('DATA_DIR') ?: getenv('RAILWAY_VOLUME_MOUNT_PATH') ?: dirname(__DIR__) . '/data', '/');
}


function db(): PDO {
    static $pdo;
    if ($pdo) return $pdo;
    $dir = data_dir();
    if (!is_dir($dir)) mkdir($dir, 0775, true);
    $pdo = new PDO('sqlite:' . $dir . '/echecs.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_TIMEOUT => 20,
    ]);
    $pdo->sqliteCreateFunction('sort_key', 'sort_key', 1, PDO::SQLITE_DETERMINISTIC);
    $pdo->exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=20000;');
    if (!$pdo->query("SELECT 1 FROM sqlite_master WHERE name='meta'")->fetch()) {
        require_once __DIR__ . '/world.php';
        // Deux premières visites simultanées : la seconde attend le verrou, puis trouve la base déjà prête.
        tx(function () use ($pdo) { if (!$pdo->query("SELECT 1 FROM sqlite_master WHERE name='meta'")->fetch()) install_world(); }, $pdo);
    }
    $pdo->exec(ANALYSIS_SCHEMA); // table ajoutée après la v1 : complète aussi les bases existantes
    return $pdo;
}

/** Transaction d'écriture : BEGIN IMMEDIATE évite deux écritures concurrentes sur le même tournoi. */
function tx(callable $fn, ?PDO $pdo = null) {
    $pdo ??= db();
    $pdo->exec('BEGIN IMMEDIATE');
    try { $r = $fn(); $pdo->exec('COMMIT'); return $r; }
    catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
}

function q(string $sql, array $args = []): PDOStatement {
    static $cache = [];
    $st = $cache[$sql] ??= db()->prepare($sql);
    // Types explicites : MAX(peak, '528') comparerait un nombre à du texte.
    foreach (array_values($args) as $i => $a) $st->bindValue($i + 1, $a, is_int($a) || is_bool($a) ? PDO::PARAM_INT : ($a === null ? PDO::PARAM_NULL : PDO::PARAM_STR));
    $st->execute();
    return $st;
}
function row(string $sql, array $args = []): ?array { $s = q($sql, $args); $r = $s->fetch(); $s->closeCursor(); return $r ?: null; }
function rows(string $sql, array $args = []): array { return q($sql, $args)->fetchAll(); }
function val(string $sql, array $args = []) { $r = row($sql, $args); return $r ? reset($r) : null; }
/** Clé de tri alphabétique sans casse ni accents : SQLite classe sinon « Élodie » après « Zoé ». */
function sort_key(string $s): string {
    static $map; $map ??= array_combine(mb_str_split('àáâãäåăąçćčđďèéêëěęğìíîïıłñńňòóôõöøőřśšşșťțùúûüůűýÿźžż'), str_split('aaaaaaaacccddeeeeeegiiiiilnnnooooooorssssttuuuuuuyyzzz'));
    return strtr(mb_strtolower(trim($s)), $map + ['æ' => 'ae', 'œ' => 'oe', 'ß' => 'ss', "i\u{307}" => 'i']);
}
function week(): int { return (int) val("SELECT v FROM meta WHERE k='week'"); }

function expected(float $a, float $b): float { return 1 / (1 + 10 ** (($b - $a) / 400)); }
function k_factor(array $p): int {
    if ($p['is_human']) return $p['games'] < 30 ? 40 : 24;
    return $p['elo'] >= 2400 ? 10 : 20;
}
/** Tire un résultat (1, 0.5, 0) du point de vue du premier joueur selon les forces réelles. */
function simulate_result(float $sa, float $sb): float {
    $e = expected($sa, $sb);
    $draw = (0.04 + 0.42 * max(0, min(1, (($sa + $sb) / 2 - 300) / 2400))) * (1 - abs(2 * $e - 1));
    $r = mt_rand() / mt_getrandmax();
    return $r < $e - $draw / 2 ? 1.0 : ($r < $e + $draw / 2 ? 0.5 : 0.0);
}
function rank_of(int $elo): int { return 1 + (int) val('SELECT COUNT(*) FROM players WHERE elo > ?', [$elo]); }
function title_of(int $elo): string { return match (true) { $elo >= 2500 => 'GMI', $elo >= 2400 => 'MI', $elo >= 2300 => 'MF', $elo >= 2200 => 'CM', default => '' }; }

const LEVELS = [[0,'Débutant'],[600,'Amateur'],[900,'Joueur de club'],[1200,'Compétiteur'],[1500,'Confirmé'],[1800,'Expert'],[2000,'Candidat maître'],[2200,'Maître'],[2400,'Maître international'],[2500,'Grand maître'],[2650,'Super grand maître']];
function level_of(int $elo): array {
    $i = 0; foreach (LEVELS as $k => $l) if ($elo >= $l[0]) $i = $k;
    $next = LEVELS[$i + 1] ?? null; $lo = LEVELS[$i][0] ?: 300;
    return ['name' => LEVELS[$i][1], 'next' => $next, 'pct' => $next ? max(2, min(100, (int) round(100 * ($elo - $lo) / ($next[0] - $lo)))) : 100];
}

// --- Web ---
function h($s): string { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }
/** Adresse d'un fichier de public/ suivie de sa date : une mise à jour remplace aussitôt la copie gardée par le navigateur. */
function asset(string $path): string { return $path . '?v=' . filemtime(dirname(__DIR__) . '/public' . $path); }
function script_nonce(): string { static $n; return $n ??= base64_encode(random_bytes(16)); }
/** Les modules s'importent entre eux sans date : cette table y ajoute la leur, pour ne jamais mêler deux versions. */
function import_map(): string {
    foreach (glob(dirname(__DIR__) . '/public/assets/*.js') as $f) { $u = '/assets/' . basename($f); $map[$u] = asset($u); }
    return '<script type="importmap" nonce="' . script_nonce() . '">' . json_encode(['imports' => $map], JSON_UNESCAPED_SLASHES) . '</script>';
}
function csrf(): string { return $_SESSION['csrf'] ??= bin2hex(random_bytes(16)); }
function check_csrf(): void {
    $t = $_SERVER['HTTP_X_CSRF'] ?? $_POST['csrf'] ?? '';
    if (!is_string($t) || !hash_equals(csrf(), $t)) throw new HttpError(403, 'Session expirée, rechargez la page.');
}
function redirect(string $to): never { header('Location: ' . $to, true, 303); exit; }
class HttpError extends RuntimeException { public function __construct(public int $status, string $m) { parent::__construct($m); } }
function me(): ?array {
    static $me = false;
    if ($me === false) $me = isset($_SESSION['uid']) ? row('SELECT p.*, u.username FROM users u JOIN players p ON p.id = u.player_id WHERE u.id = ?', [$_SESSION['uid']]) : null;
    return $me;
}
function pname(array $p): string { return trim($p['first'] . ' ' . $p['last']); }
function avatar(array $p, int $size = 40): string {
    // Une vraie image déposée dans data/photos/{id}.jpg remplace le portrait dessiné.
    if (is_file(data_dir() . '/photos/' . (int) $p['id'] . '.jpg')) return '<img class="av" width="' . $size . '" height="' . $size . '" loading="lazy" alt="" src="/photo/' . (int) $p['id'] . '">';
    return '<span class="av" style="width:' . $size . 'px;height:' . $size . 'px" data-av="' . h($p['avatar']) . '"></span>';
}
function flag(string $c): string { return '<img class="flag" src="/assets/flags/' . h($c) . '.svg" alt="' . h(COUNTRIES[$c][0] ?? '') . '" title="' . h(COUNTRIES[$c][0] ?? '') . '" width="20" height="15">'; }
function plink(array $p, bool $av = true): string {
    $t = title_of((int) $p['elo']);
    return '<a class="pl" href="/joueur/' . (int) $p['id'] . '">' . ($av ? avatar($p, 32) : '') . ($t ? '<b class="ti">' . $t . '</b>' : '') . '<span>' . h(pname($p)) . '</span>' . flag($p['country']) . '</a>';
}
function pts(float $s): string { $i = (int) floor($s); return $s == $i ? (string) $i : ($i ? $i : '') . '½'; }
function delta($d): string { $d = (int) $d; return $d > 0 ? '<span class="up">+' . $d . '</span>' : ($d < 0 ? '<span class="down">−' . abs($d) . '</span>' : '<span class="mut">0</span>'); }
