import { geberFinden, norm } from './geber.js?v=4';
// Liest Name, Datum, Betrag und Zahlungsziel aus dem erkannten Rechnungstext.
const MONATE = { jan: 1, feb: 2, mär: 3, mar: 3, mae: 3, apr: 4, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dez: 12 };
const ZAHLWORT = { ein: 1, einem: 1, einer: 1, eines: 1, zwei: 2, drei: 3, vier: 4, sechs: 6, acht: 8, zehn: 10, vierzehn: 14, dreißig: 30, dreissig: 30 };
const DATUM = /(\d{1,2})\s?[.,]\s?(\d{1,2})\s?[.,]\s?(20\d{2}|\d{2})(?!\d)|(\d{1,2})\.?\s+(Jan|Feb|Mär|Mar|Mae|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)[a-zäöü]*\.?\s+(20\d{2})/gi;

const iso = (j, m, t) => {
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCMonth() === m - 1 && d.getUTCDate() === t ? d.toISOString().slice(0, 10) : null;
};

export function findeDaten(zeile) {
  const out = [];
  for (const m of zeile.matchAll(DATUM)) {
    const d = m[4]
      ? iso(+m[6], MONATE[m[5].toLowerCase()], +m[4])
      : iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    if (d) out.push({ datum: d, pos: m.index });
  }
  return out;
}

export function betragLesen(text) {
  let s = String(text ?? '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s)) return null;
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (c > p) s = s.replace(/\./g, '').replace(',', '.');
  else if (c >= 0) s = s.replace(/,/g, '');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function findeBetraege(zeile, punktErlaubt) {
  const ohneDatum = zeile.replace(DATUM, ' ');
  const re = punktErlaubt
    ? /(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+|\d{1,6})\s?[.,]\s?(\d{2})(?![\d%]|\s?%|[.,]\d)/g
    : /(?<![\d.,])(\d{1,3}(?:[. ]\d{3})+|\d{1,6})\s?,\s?(\d{2})(?![\d%]|\s?%|[.,]\d)/g;
  return [...ohneDatum.matchAll(re)].map(m => Number(m[1].replace(/[. ]/g, '') + '.' + m[2]));
}

const BETRAG_WORTE = [
  [/rechnungs\s?-?\s?betrag|zahl\s?betrag|zu\s+zahlen(?!\s+bis)|zahlender\s+betrag|end\s?betrag|rechnungs\s?summe|forderungs?\s?betrag/i, 5],
  [/gesamt\s?-?\s?(betrag|summe|preis)|überweisen|brutto/i, 4],
  [/\bgesamt\b|\bsumme\b|\btotal\b/i, 3],
  [/\bbetrag\b/i, 2],
];

function betragFinden(zeilen) {
  let best = null;
  const pruefe = (wert, gewicht) => {
    if (wert > 0 && (!best || gewicht > best.gewicht || (gewicht === best.gewicht && wert > best.wert))) best = { wert, gewicht };
  };
  zeilen.forEach((z, i) => {
    if (/zwischen\s?summe|netto|minderung|übertrag/i.test(z)) return;
    const g = BETRAG_WORTE.find(([re]) => re.test(z))?.[1] ?? 0;
    let werte = findeBetraege(z, g > 0);
    // Steht der Betrag in der Zeile darunter?
    if (g >= 3 && !werte.length && zeilen[i + 1]) werte = findeBetraege(zeilen[i + 1], true);
    // "brutto/MwSt"-Zeilen enthalten mehrere Zahlen, die größte ist der Endbetrag
    if (werte.length) pruefe(Math.max(...werte), g);
  });
  return best?.wert ?? null;
}

const ZIEL = /zahlbar|fällig|faellig|zahlungsziel|zu\s+zahlen\s+bis|bis\s+(spätestens\s+)?(zum|am)|spätestens|überweisen|begleichen|zahlung/i;

function datumFinden(zeilen) {
  const heute = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  let best = null;
  zeilen.forEach((z, i) => {
    let daten = findeDaten(z);
    let g = 1;
    if (/rechnungs\s?-?\s?datum|rechnung\s+vom|datum\s+der\s+rechnung/i.test(z)) g = 6;
    else if (/geburt|geb\.|patient/i.test(z)) g = -1;
    else if (/behandlung|leistung|zeitraum|termin/i.test(z)) g = 0;
    else if (ZIEL.test(z)) g = -1;
    else if (/\bdatum\b/i.test(z)) g = 5;
    else if (/,\s*(den\s+)?\d/i.test(z) || /\bden\s+\d/i.test(z)) g = 4;
    if (g >= 5 && !daten.length && zeilen[i + 1]) daten = findeDaten(zeilen[i + 1]);
    for (const d of daten) {
      if (d.datum > heute || d.datum < '2010') continue;
      if (g >= 0 && (!best || g > best.g)) best = { g, datum: d.datum };
    }
  });
  return best?.datum ?? null;
}

export function plusTage(datum, tage) {
  const d = new Date(datum + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

function zielFinden(zeilen, rechnungsdatum) {
  for (let i = 0; i < zeilen.length; i++) {
    if (!ZIEL.test(zeilen[i])) continue;
    const block = zeilen.slice(i, i + 3).join(' ');
    const d = findeDaten(block).find(x => !rechnungsdatum || x.datum > rechnungsdatum);
    if (d) return { datum: d.datum, berechnet: null };
  }
  const text = zeilen.join(' ');
  const m = text.match(/(?:innerhalb|binnen|innert|zahlungsziel|zahlbar|fällig)[^.\d]{0,40}?\b(\d{1,2}|ein(?:em|er|es)?|zwei|drei|vier|sechs|acht|zehn|vierzehn|drei(?:ß|ss)ig)\s+(?:[a-zäöü]+\s+)?(tag|woche|monat)/i);
  if (m && rechnungsdatum) {
    const n = Number(m[1]) || ZAHLWORT[m[1].toLowerCase()];
    const tage = n * { tag: 1, woche: 7, monat: 30 }[m[2].toLowerCase()];
    if (tage) return { datum: plusTage(rechnungsdatum, tage), berechnet: tage };
  }
  return { datum: null, berechnet: null };
}

/** Blaue Privatrezepte der Apotheke: PZN, Taxe, Apotheken-Nummer, aut idem, Rp. mit Apotheke … */
export function istRezept(text) {
  const t = String(text);
  return /\bPZN\s?-?\s?\d{6}|apotheken\s?-?\s?nummer|bezugsdatum|aut[\s-]?idem|privatrezept|gesamt\s?-?\s?brutto[\s\S]{0,200}taxe/i.test(t)
    || (/\bRp\b\.?/.test(t) && /apothe/i.test(t));
}

/** Häufigster Betrag aus den Ziffern-Durchgängen; bei Gleichstand gewinnt der, der auch im Fließtext steht. */
export function rezeptBetrag(funde, zeilen = []) {
  const zaehl = new Map();
  for (const f of funde) {
    const gesehen = new Set();
    for (const m of String(f).matchAll(/(?<![\d.,])(\d{1,4})[.,](\d{2})(?![\d.,])/g)) {
      const w = Number(m[1] + '.' + m[2]);
      if (w >= .5 && w <= 5000 && !gesehen.has(w)) { gesehen.add(w); zaehl.set(w, (zaehl.get(w) ?? 0) + 1); }
    }
  }
  const imText = new Set(zeilen.flatMap(z => findeBetraege(z, true)));
  // Gegenprobe Taxe-Spalte: dort steht derselbe Betrag in Cent ohne Komma (15,89 → 1589)
  const ohneKomma = funde.map(f => String(f).replace(/\D+/g, ' '));
  let best = null;
  for (const [wert, n] of zaehl) {
    const cent = String(Math.round(wert * 100));
    const taxe = cent.length >= 3 ? ohneKomma.filter(f => f.includes(cent)).length : 0;
    const punkte = n + taxe + (imText.has(wert) ? .5 : 0);
    if (!best || punkte > best.punkte) best = { wert, punkte };
  }
  return best?.wert ?? null;
}

export function rechnungLesen(text, kopf = [], gelernt = [], ziffern = []) {
  const zeilenR = text.split(/\r?\n/).map(z => z.replace(/\t/g, ' ').trim()).filter(Boolean);
  if (istRezept(text)) {
    // Name: "Apotheke", außer der Nutzer hat ihn früher für Rezepte anders gewählt
    const frueher = gelernt.find(r => norm(r.erkannt) === 'apotheke')?.name;
    const name = frueher || 'Apotheke';
    const datum = datumFinden(zeilenR);
    const brutto = zeilenR.findIndex(z => /gesamt\s?-?\s?brutto/i.test(z));
    const betrag = rezeptBetrag(ziffern, zeilenR)
      ?? (brutto >= 0 ? findeBetraege(zeilenR.slice(brutto, brutto + 3).join(' '), true)[0] ?? null : null);
    return { name, erkannt: 'Apotheke', vorschlaege: [], arztFehlt: false, rezept: true, datum, betrag, faellig: null, faelligTage: null };
  }
  return rechnungLesenAllgemein(text, kopf, gelernt);
}

function rechnungLesenAllgemein(text, kopf = [], gelernt = []) {
  const zeilen = text.split(/\r?\n/).map(z => z.replace(/\t/g, ' ').trim()).filter(Boolean);
  const datum = datumFinden(zeilen);
  const ziel = zielFinden(zeilen, datum);
  const geber = geberFinden(zeilen, kopf, gelernt);
  return { ...geber, datum, betrag: betragFinden(zeilen), faellig: ziel.datum, faelligTage: ziel.berechnet };
}
