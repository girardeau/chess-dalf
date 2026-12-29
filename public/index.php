<?php
declare(strict_types=1);
// Avec le serveur intégré de PHP, laisse passer les fichiers statiques.
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');
if (PHP_SAPI === 'cli-server' && $path !== '/' && is_file(__DIR__ . $path)) return false;

ini_set('display_errors', '0');
require __DIR__ . '/../app/core.php';
require __DIR__ . '/../app/tournament.php';
require __DIR__ . '/../app/personality.php';
require __DIR__ . '/../app/pages.php';

if ($path === '/sante') { header('Content-Type: text/plain'); echo val('SELECT COUNT(*) FROM players') > 0 ? 'ok' : 'vide'; exit; }
if (preg_match('~^/photo/(\d+)$~', $path, $m)) {
    $f = data_dir() . '/photos/' . $m[1] . '.jpg';
    if (!is_file($f)) { http_response_code(404); exit; }
    header('Content-Type: image/jpeg'); header('Cache-Control: public, max-age=86400'); readfile($f); exit;
}

$https = ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
$sess = data_dir() . '/sessions';
if (!is_dir($sess)) @mkdir($sess, 0770, true);
session_save_path($sess);
ini_set('session.gc_maxlifetime', '2592000');
session_set_cookie_params(['lifetime' => 2592000, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => $https]);
session_name('echecs');
session_start();
header('X-Content-Type-Options: nosniff'); header('X-Frame-Options: DENY'); header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'nonce-" . script_nonce() . "'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");

try { route($path, $_SERVER['REQUEST_METHOD']); }
catch (Throwable $e) {
    if (!$e instanceof HttpError) { error_log((string) $e); $e = new HttpError(500, 'Une erreur est survenue. Réessayez dans un instant.'); }
    http_response_code($e->status);
    if (str_starts_with($path, '/api/')) { header('Content-Type: application/json'); echo json_encode(['error' => $e->getMessage()]); }
    else page('Oups', '<div class="card center"><h1>' . h($e->getMessage()) . '</h1><p><a class="btn" href="/">Retour à l\'accueil</a></p></div>');
}
