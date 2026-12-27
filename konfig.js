// Einstellungen dieses Geräts: wer erstattet und wo die Dateien liegen.
const SCHLUESSEL = 'rechnungen.einstellungen';
const STANDARD = { kasse: 'Krankenversicherung', beihilfe: '', personen: [], ort: 'teilen' };
export const eingerichtet = () => localStorage.getItem(SCHLUESSEL) != null;
export const einstellungen = () => ({ ...STANDARD, ...JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}') });
export const einstellungenSpeichern = e => localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
/** Namen aus dem Eingabefeld: mit Komma getrennt, ohne Doppelte, höchstens acht. */
export const namenLesen = s => s.split(/[,;\n]/).map(n => n.replace(/\s+/g, ' ').trim().slice(0, 30)).filter((n, i, a) => n && a.findIndex(x => x.toLowerCase() === n.toLowerCase()) === i).slice(0, 8);
/** Erstattende Stellen als [Feld, Name]; die zweite nur, wenn sie eingerichtet ist. */
export const stellen = () => { const e = einstellungen(); return [['kasse', e.kasse], ...(e.beihilfe ? [['beihilfe', e.beihilfe]] : [])]; };
