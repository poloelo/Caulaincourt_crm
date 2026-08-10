/**
 * Parseur CSV minimal mais correct (RFC 4180) : guillemets, guillemets
 * échappés (""), virgules et sauts de ligne dans les champs, CRLF.
 * Le CSV du site contient des libellés comme "One cut 1827 ""N""" — un
 * simple split(',') ne suffit pas, et on évite une dépendance de plus.
 */
export function parseCsv(contenu) {
  const texte = contenu.charCodeAt(0) === 0xfeff ? contenu.slice(1) : contenu; // BOM
  const lignes = [];
  let champ = '';
  let ligne = [];
  let dansGuillemets = false;

  for (let i = 0; i < texte.length; i += 1) {
    const c = texte[i];

    if (dansGuillemets) {
      if (c === '"') {
        if (texte[i + 1] === '"') { champ += '"'; i += 1; }
        else dansGuillemets = false;
      } else {
        champ += c;
      }
      continue;
    }

    if (c === '"') { dansGuillemets = true; continue; }
    if (c === ',') { ligne.push(champ); champ = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') { ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; continue; }
    champ += c;
  }
  if (champ !== '' || ligne.length > 0) { ligne.push(champ); lignes.push(ligne); }

  if (lignes.length === 0) return [];
  const entetes = lignes[0].map((h) => h.trim());
  return lignes.slice(1)
    .filter((l) => l.some((v) => v.trim() !== ''))
    .map((l) => Object.fromEntries(entetes.map((h, i) => [h, (l[i] ?? '').trim()])));
}

/**
 * "390 €" -> { min: 390, max: 390 }
 * "595 € – 640 €" -> { min: 595, max: 640 }  (tiret demi-cadratin du site)
 * "" -> { min: null, max: null }
 */
export function parsePrix(brut) {
  if (!brut) return { min: null, max: null };
  const nombres = String(brut)
    .replace(/ /g, ' ')
    .match(/\d[\d\s.,]*/g);
  if (!nombres) return { min: null, max: null };
  const valeurs = nombres
    .map((n) => Number(n.replace(/\s/g, '').replace(',', '.')))
    .filter((n) => Number.isFinite(n));
  if (valeurs.length === 0) return { min: null, max: null };
  return { min: Math.min(...valeurs), max: Math.max(...valeurs) };
}
