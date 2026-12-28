<?php
declare(strict_types=1);

/** Personnalité d'un joueur humain : le navigateur la calcule à partir des dernières parties (personality.js). */
function personality_section(array $p): string {
    if (!$p['is_human']) return '';
    $id = (int) $p['id']; $games = [];
    foreach (rows("SELECT g.*, a.moves review FROM games g LEFT JOIN analyses a ON a.game_id=g.id AND a.version=? WHERE (g.white=? OR g.black=?) AND g.human=1 AND g.result IS NOT NULL AND g.moves<>'' ORDER BY g.id DESC LIMIT 100", [ANALYSIS_VERSION, $id, $id]) as $g) {
        $w = (int) $g['white'] === $id;
        // De l'analyse, seuls servent les coups du joueur : [phase, % de chances perdues, matériel offert].
        $own = $g['review'] ? array_values(array_filter(json_decode($g['review'], true), fn($i) => ($i % 2 === 0) === $w, ARRAY_FILTER_USE_KEY)) : null;
        $games[] = ['color' => $w ? 'w' : 'b', 'moves' => $g['moves'], 'clock' => $g[$w ? 'wclock' : 'bclock'], 'elo' => $g[$w ? 'welo' : 'belo'],
            'review' => $own ? array_map(fn($m) => [$m['phase'], $m['loss'], $m['sac']], $own) : null];
    }
    $data = json_encode(['games' => $games, 'elo' => $p['elo'], 'styles' => array_map(fn($s) => [$s[0], $s[1]], STYLES)], JSON_HEX_TAG | JSON_HEX_AMP);
    return '<section class="card perso" id="perso"><h2>Personnalité</h2><div id="persobody" aria-live="polite"><p class="mut">Lecture des parties…</p></div></section>'
        . '<script type="application/json" id="persodata">' . $data . '</script><script type="module" src="/assets/personality-view.js"></script>';
}
