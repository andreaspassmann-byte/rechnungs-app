// Einstellungen dieses Geräts: wer erstattet und wo die Dateien liegen.
const SCHLUESSEL = 'rechnungen.einstellungen';
const STANDARD = { kasse: 'Krankenversicherung', beihilfe: '', ort: 'teilen' };
export const eingerichtet = () => localStorage.getItem(SCHLUESSEL) != null;
export const einstellungen = () => ({ ...STANDARD, ...JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}') });
export const einstellungenSpeichern = e => localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
/** Erstattende Stellen als [Feld, Name]; die zweite nur, wenn sie eingerichtet ist. */
export const stellen = () => { const e = einstellungen(); return [['kasse', e.kasse], ...(e.beihilfe ? [['beihilfe', e.beihilfe]] : [])]; };
