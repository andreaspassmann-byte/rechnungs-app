/**
 * Schlägt anhand des Rechnungstextes eine der eingetragenen Personen vor; '' wenn es nicht eindeutig ist.
 * Die erste Person ist meist auch Empfänger der Post und zählt deshalb weniger als eine andere.
 */
export function personFinden(text, personen) {
  const zeilen = text.split('\n');
  const muster = personen.map(p => [p, new RegExp(`(?<![a-zäöüß])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zäöüß])`, 'i')]);
  const in_ = z => muster.filter(([, re]) => re.test(z)).map(([p]) => p);
  // Angaben zum Patienten zählen mehr als die Anschrift
  for (const [i, z] of zeilen.entries()) {
    if (!/patient|behandelte?\s+person|versicherte|leistungen?\s+für|behandlung\s+(?:von|für)|\bgeb\b|geboren/i.test(z)) continue;
    const p = in_(z).length ? in_(z) : in_(zeilen[i + 1] ?? '');
    if (p.length === 1) return p[0];
  }
  // Ärzte mit gleichem Vornamen nicht mitzählen
  const alle = new Set(zeilen.filter(z => !/\b(?:dr|dres|prof|dipl)\b/i.test(z)).flatMap(in_));
  if (alle.size > 1) alle.delete(personen[0]);
  return alle.size === 1 ? [...alle][0] : '';
}
