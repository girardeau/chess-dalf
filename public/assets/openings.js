// Répertoire d'ouvertures : [nom, styles qui l'affectionnent, coups en notation SAN]
const T = `
Partie italienne|universel,tacticien|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O
Partie espagnole|theoricien,positionnel|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O
Défense berlinoise|defenseur,finaliste|e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8
Gambit Evans|gambiteur,attaquant|e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O
Gambit du roi|gambiteur,attaquant|e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5 Nf6
Partie viennoise|attaquant,createur|e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7
Partie écossaise|tacticien,blitzeur|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7
Gambit danois|gambiteur,blitzeur|e4 e5 d4 exd4 c3 dxc3 Bc4 cxb2 Bxb2 d5
Défense des deux cavaliers|tacticien,contreur|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6
Défense Petrov|defenseur,finaliste|e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Be7
Défense Philidor|defenseur|e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7 Bc4 Be7 O-O O-O
Attaque du berger|blitzeur,createur|e4 e5 Bc4 Nc6 Qh5 g6 Qf3 Nf6
Sicilienne Najdorf|theoricien,contreur,calculateur|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6
Sicilienne Dragon|attaquant,tacticien|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6
Sicilienne Taïmanov|universel,contreur|e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7 Be3 a6
Sicilienne fermée|positionnel,attaquant|e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6
Sicilienne Alapin|universel,finaliste|e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6
Gambit Morra|gambiteur,blitzeur|e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 d6 Bc4 e6
Française d'avance|positionnel,contreur|e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 c4
Française Winawer|contreur,calculateur|e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7
Française d'échange|defenseur,finaliste|e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3 Bd6 O-O O-O
Caro-Kann classique|defenseur,positionnel,finaliste|e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6
Caro-Kann d'avance|positionnel,calculateur|e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5
Défense scandinave|blitzeur,createur|e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5
Défense Pirc|contreur,createur|e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6
Défense Alekhine|createur,contreur|e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4 Be2 e6
Gambit dame refusé|positionnel,defenseur,theoricien|d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6
Gambit dame accepté|universel,finaliste|d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6
Défense slave|positionnel,theoricien|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4
Système de Londres|defenseur,universel,blitzeur|d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6
Londres contre l'est-indienne|defenseur,universel|d4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6
Est-indienne|attaquant,contreur|d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6
Nimzo-indienne|theoricien,positionnel,calculateur|d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5
Ouest-indienne|positionnel,finaliste|d4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3 Bb4+ Bd2 Be7
Grünfeld|contreur,theoricien|d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5
Gambit Benko|gambiteur,contreur|d4 Nf6 c4 c5 d5 b5 cxb5 a6 bxa6 Bxa6 Nc3 d6
Gambit Budapest|gambiteur,createur|d4 Nf6 c4 e5 dxe5 Ng4 Bf4 Nc6 Nf3 Bb4+
Défense hollandaise|attaquant,createur|d4 f5 g3 Nf6 Bg2 e6 Nf3 Be7 O-O O-O c4 d6
Gambit Blackmar-Diemer|gambiteur,blitzeur|d4 d5 e4 dxe4 Nc3 Nf6 f3 exf3 Nxf3 g6
Partie catalane|positionnel,theoricien,finaliste|d4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6
Partie anglaise|positionnel,calculateur|c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nb6
Anglaise symétrique|positionnel,finaliste|c4 c5 Nf3 Nf6 Nc3 Nc6 g3 g6 Bg2 Bg7 O-O O-O
Ouverture Réti|createur,positionnel|Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7 O-O O-O b3 c5
Attaque est-indienne|attaquant,universel|Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O Nbd2 c5
Ouverture Larsen|createur|b3 e5 Bb2 Nc6 e3 d5 Bb5 Bd6
Ouverture Bird|createur,attaquant|f4 d5 Nf3 Nf6 e3 g6 Be2 Bg7 O-O O-O
Attaque Grob|createur|g4 d5 Bg2 c6 h3 e5 d4 e4
Orang-outan|createur|b4 e5 Bb2 Bxb4 Bxe5 Nf6 c4 O-O Nf3 Nc6`;
export const OPENINGS = T.trim().split('\n').map(l => { const [name, styles, moves] = l.split('|'); return {name, styles: styles.split(','), moves: moves.split(' ')}; });
const FAMILY = [['e4 e5', 'Partie ouverte'], ['e4 c5', 'Défense sicilienne'], ['e4 e6', 'Défense française'], ['e4 c6', 'Défense Caro-Kann'], ['e4', 'Début du pion roi'], ['d4 d5', 'Partie du pion dame'], ['d4 Nf6', 'Défense indienne'], ['d4', 'Début du pion dame'], ['c4', 'Partie anglaise'], ['Nf3', 'Ouverture Réti'], ['f4', 'Ouverture Bird'], ['b3', 'Ouverture Larsen'], ['b4', 'Orang-outan'], ['g4', 'Attaque Grob']];
// Nom précis si une seule ligne du répertoire correspond, sinon la famille.
export function openingName(sans) {
  let n = 0, hit = [];
  for (const o of OPENINGS) { let i = 0; while (i < sans.length && i < o.moves.length && sans[i] === o.moves[i]) i++;
    if (i > n) { n = i; hit = [o]; } else if (i && i === n) hit.push(o); }
  if (hit.length === 1 && n >= 4) return hit[0].name;
  const line = sans.slice(0, 2).join(' ') + ' '; return FAMILY.find(f => line.startsWith(f[0] + ' '))?.[1] || '';
}
