// Bestimmt den Rechnungsgeber aus dem Briefkopf. Bei Abrechnungsstellen (PVS usw.): "PVS" + behandelnder Arzt.
export const norm = s => String(s).toLowerCase().replace(/[^a-zäöüß0-9]/g, '');

const STELLEN = [
  ['PVS', /(?<![a-zäöü])pvs(?![a-zäöü])|privat(zahn)?ärztliche\s+verrechnungs/i, true],
  ['BFS', /(?<![a-zäöü])bfs(?![a-zäöü])/i, true],
  ['mediserv', /mediserv/i, true],
  ['DZR', /\bDZR\b|deutsches\s+zahnärztliches\s+rechenzentrum/i, true],
  ['PAS', /\bPAS\b/, false],
  ['Medas', /\bmedas\b/i, false],
  ['unimed', /\bunimed\b/i, false],
];
const FACH = /orthop|physio|psycho|zahn|kiefer|dermat|hautarzt|neurolog|kardiol|radiolog|augen|\bhno\b|gynäk|frauen[aä]rzt|kinder[aä]rzt|urolog|osteo|logop|ergother|chirurg|internist|patholog|therapie|therapeut|hausarzt|hausärzt|familien|heilprakt/i;
const ORT = /praxis|klinik|krankenhaus|hospital|zentrum|labor|apotheke|\bmvz\b|institut|sanitätshaus|optik|\bärzte|ärzte\b|\bUKA\b|\bUK\s+[A-Z]|\bSKL\b|\bZAP\b/i;
const TITEL = /(^|\s)(dr|dres|prof|dipl|pd)\s?[.,]/i;
const FIRMA = /\b(gmbh|ag|kg|gbr|mbb|ohg|partg|e\.\s?k)\b/i;
const STOER = /stra(ß|ss)e\b|str\.|weg\s+\d|platz\s+\d|telefon|\btel\b|\bfax\b|www|https?|@|\.de\b|iban|\bbic\b|bank|sparkasse|rechnung|datum|\bseite\b|steuer|\bust\b|kunden|sprechzeit|öffnungszeit|uhr\b|geehrte|patient|geboren|\bgeb\.|diagnose|betrag|zahlung|überweis|postfach|auftrag|behandl|leistung|beratung|untersuchung|ziffer|\bgo[äa]\b|\bgoz\b/i;
const PERSON = /^(?:[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?\s+){1,2}(?:(?:von|van|de|zu)\s+)?[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?$/;
const BEZUG = /(?:im\s+(?:namen\s+und\s+(?:im\s+)?)?auftrage?(?:\s+(?:von|der|des|für))?|auftraggeber(?:in)?|leistungserbringer(?:in)?|rechnungssteller(?:in)?|behandelnde[rn]?\s+(?:arzt|ärztin|ärzte|zahnarzt|zahnärztin|praxis)|(?:leistungen?|behandlung(?:en)?|honorar(?:forderung)?|forderung|liquidation|rechnung|abrechnung)\s+(?:von|der|des|durch|für)|erbracht\s+(?:von|durch)|mandant(?:in)?|(?:^|\s)(?:arzt|ärztin|praxis|klinik)\s*:)\s*:?\s*(.*)$/i;

function putzen(s) {
  s = s.replace(/[„“”"»«_=~<>{}\[\]\\]+/g, ' ');
  const teile = /\bdres\b/i.test(s) ? /\s[|•·*]\s|\s[-–—]\s|\s{3,}/ : /\s*[|•·*]\s*|\s[-–—]\s|,\s|\s{3,}/;
  s = s.split(teile).find(t => /[A-Za-zÄÖÜäöü]{2}/.test(t)) ?? '';
  return s.replace(/\s+\d{5}\s.*$/, '').replace(/^[^A-Za-zÄÖÜäöü0-9]+|[^A-Za-zÄÖÜäöüß0-9.)]+$/g, '')
    .replace(/^(?:herrn?|frau|der|die|den|des|dem|das|firma|ihre?|\d{1,2})\s+(?=\S)/i, '').replace(/\s+/g, ' ').trim().slice(0, 70);
}
const brauchbar = n => n.length >= 3 && (n.match(/[a-zäöüß]/gi) ?? []).length >= n.length * .6;

/** Familiennamen des Empfängers, damit er nicht als Rechnungsgeber gilt. */
function empfaenger(zeilen) {
  const namen = new Set();
  const nimm = s => {
    const w = (s ?? '').split(/,|\bgeb/i)[0].match(/[A-ZÄÖÜ][a-zäöüß]{2,}(?:-[A-ZÄÖÜ][a-zäöüß]+)?/g);
    if (w && w.length <= 4) namen.add(norm(w.at(-1)));
  };
  zeilen.forEach((z, i) => {
    const a = z.match(/^\s*(?:an\s+)?(?:herrn?|frau|familie)(?:\s+und\s+(?:herrn?|frau))?\b[\s:]*(.*)$/i);
    if (a && !TITEL.test(z)) nimm(/[A-ZÄÖÜ][a-zäöüß]{2}/.test(a[1]) ? a[1] : zeilen[i + 1]);
    const g = z.match(/geehrte[rs]?\s+(?:frau|herr)\s+(.*)$/i);
    if (g) nimm(g[1]);
    const p = z.match(/patient(?:in)?(?:\s*\/\s*in)?\s*:\s*(.*)$/i);
    if (p) nimm(p[1]);
  });
  return namen;
}

function bewerten(zeilen, fremd) {
  const gefunden = new Map();
  zeilen.forEach((z, i) => {
    const roh = z.t, n = putzen(roh);
    if (!brauchbar(n) || /\d{1,2}\s?\.\s?\d{1,2}\s?\.\s?\d{2,4}|\d,\d{2}(?!\d)/.test(roh)) return;
    const woerter = n.split(/[\s]+/).map(norm);
    if (woerter.some(w => fremd.has(w)) || STELLEN.some(([, re]) => re.test(n)) || STOER.test(n)) return;
    let g = 0, name = n;
    if (TITEL.test(n)) g += 5;
    if (ORT.test(n)) g += 4;
    if (FACH.test(n)) g += 4;
    if (FIRMA.test(n)) g += 2;
    if (/fach(arzt|ärzt)|^(arzt|ärzt\w*)\s+für|schwerpunkt|tätigkeit|akupunktur|sportmedizin$/i.test(n)) g -= 4;
    // "Physiotherapie" allein: Namen aus der Nachbarzeile dazunehmen
    if (g > 0 && !TITEL.test(n) && /^(?:(?:gemeinschafts)?praxis\s+(?:für\s+)?)?[A-Za-zÄÖÜäöüß-]+$/i.test(n) && n.length > 5) {
      const nachbar = [zeilen[i + 1], zeilen[i - 1]].filter(Boolean).map(x => putzen(x.t))
        .find(x => (PERSON.test(x) || TITEL.test(x)) && !FACH.test(x) && !ORT.test(x) && !STOER.test(x) && !x.split(' ').some(w => fremd.has(norm(w))));
      if (nachbar) { name = `${n} ${nachbar}`; g += 2; }
    }
    if (g <= 0) return;
    g += Math.min(3, Math.max(0, (z.h - 1) * 2)) - Math.min(3, i * .08);
    const alt = gefunden.get(norm(name));
    if (!alt || g > alt.g) gefunden.set(norm(name), { name, g });
  });
  return [...gefunden.values()].sort((a, b) => b.g - a.g);
}

/**
 * kopf: Zeilen des Briefkopfs [{t: Text, h: Schriftgröße im Verhältnis zur mittleren}]
 * gelernt: frühere Korrekturen [{erkannt, name}], neueste zuerst
 */
export function geberFinden(textZeilen, kopf = [], gelernt = []) {
  const alle = [...kopf.map(k => k.t), ...textZeilen];
  const oben = [...kopf, ...textZeilen.slice(0, 25).map(t => ({ t, h: 1 }))];
  const fremd = empfaenger(alle);
  const stelle = STELLEN.find(([, re, ueberall]) => (ueberall ? alle : oben.map(z => z.t)).some(z => re.test(z)))?.[0];

  // Ausdrückliche Angabe wie "im Auftrag von Dr. ..." geht vor
  let genannt = '';
  for (const liste of [textZeilen, kopf.map(k => k.t)]) {
    for (let i = 0; i < liste.length && !genannt; i++) {
      const m = liste[i].match(BEZUG);
      if (!m) continue;
      for (const roh of [m[1], liste[i + 1] ?? '']) {
        const n = putzen(roh);
        if (brauchbar(n) && !STOER.test(n) && (TITEL.test(n) || ORT.test(n) || FACH.test(n)) && !STELLEN.some(([, re]) => re.test(n))
          && !n.split(' ').some(w => fremd.has(norm(w)))) { genannt = n; break; }
      }
    }
  }

  const treffer = bewerten(oben, fremd).map(t => t.name);
  if (genannt) treffer.unshift(genannt);
  const namen = [];
  for (const t of treffer) if (!namen.some(n => norm(n) === norm(t))) namen.push(t);
  const zap = !stelle && oben.some(z => /\bZAP\b/.test(z.t));
  const mitStelle = n => stelle ? `${stelle} ${n}` : n;
  let vorschlaege = namen.slice(0, 5).map(mitStelle);
  if (zap) vorschlaege = ['ZAP', ...vorschlaege.filter(v => v !== 'ZAP')];
  if (stelle) vorschlaege.push(stelle);
  const erkannt = vorschlaege[0] ?? '';
  // Nur "PVS" ohne Arzt ist zu ungenau, um daraus eine frühere Korrektur abzuleiten
  const frueher = erkannt && erkannt !== stelle ? gelernt.find(g => norm(g.erkannt) === norm(erkannt))?.name : null;
  if (frueher) vorschlaege = [frueher, ...vorschlaege.filter(v => v !== frueher)];
  return { name: vorschlaege[0] ?? '', erkannt, vorschlaege: vorschlaege.slice(0, 5), arztFehlt: !!stelle && erkannt === stelle };
}
