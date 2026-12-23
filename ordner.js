// Ablage in einem frei gewählten Ordner (Chrome und Edge am Computer).
import { zusammenfuehren } from './github.js?v=1';
export const moeglich = 'showDirectoryPicker' in window;
const EXCEL = 'Rechnungen.xlsx', DATEN = 'Rechnungen-Sicherung.json', STAND = 'rechnungen.ordnerStand';

const db = () => new Promise((ok, n) => {
  const r = indexedDB.open('rechnungen-ordner', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('ordner');
  r.onsuccess = () => ok(r.result); r.onerror = () => n(r.error);
});
async function tu(art, f) {
  const d = await db();
  try { return await new Promise((ok, n) => { const t = d.transaction('ordner', art), r = f(t.objectStore('ordner')); t.oncomplete = () => ok(r.result); t.onerror = () => n(t.error); }); }
  finally { d.close(); }
}
export const gewaehlt = () => tu('readonly', s => s.get('ziel'));
export const waehlen = () => showDirectoryPicker({ id: 'rechnungen', mode: 'readwrite' });
export async function uebernehmen(ordner) {
  const alt = await gewaehlt();
  if (!alt || !await alt.isSameEntry(ordner)) localStorage.removeItem(STAND);
  await tu('readwrite', s => s.put(ordner, 'ziel'));
}
/** Der Browser fragt nach einem Neustart erneut; fragen darf er nur direkt nach einem Tipp. */
export async function erlaubt(ordner, fragen) {
  const o = { mode: 'readwrite' };
  if (await ordner.queryPermission(o) === 'granted') return true;
  return fragen && await ordner.requestPermission(o) === 'granted';
}

const gibt = (o, name) => o.getFileHandle(name).then(h => h.getFile(), e => { if (e.name === 'NotFoundError') return null; throw e; });
async function schreiben(o, name, daten) {
  try {
    const w = await (await o.getFileHandle(name, { create: true })).createWritable();
    await w.write(daten); await w.close();
  } catch (e) {
    if (e.name === 'NoModificationAllowedError' || e.name === 'InvalidStateError') throw new Error(`„${name}“ ist gerade in einem anderen Programm geöffnet. Bitte dort schließen und dann synchronisieren.`);
    throw e;
  }
}
async function freierName(o, stamm, endung) {
  for (let n = 1; ; n++) { const name = `${stamm}${n > 1 ? ` (${n})` : ''}.${endung}`; if (!await gibt(o, name)) return name; }
}

/** beleg(name) liefert den Inhalt, stamm(rechnung) den lesbaren Dateinamen ohne Endung. */
export async function abgleichen(ordner, holeLokal, excel, form, beleg, stamm) {
  const stand = { belege: {}, ...JSON.parse(localStorage.getItem(STAND) ?? '{}') };
  const merke = () => localStorage.setItem(STAND, JSON.stringify(stand));
  try {
    const fern = await gibt(ordner, DATEN), fernText = fern ? await fern.text() : '';
    let fernDaten = [];
    if (fernText) try { fernDaten = JSON.parse(fernText); } catch { throw new Error(`„${DATEN}“ im Ordner ist beschädigt. Bitte umbenennen oder einen anderen Ordner wählen.`); }
    const alle = zusammenfuehren(holeLokal(), fernDaten), text = JSON.stringify(alle, null, 1);
    const da = await gibt(ordner, EXCEL);
    if (text !== fernText || !da || stand.form !== form) {
      if (da && stand.groesse != null && da.size !== stand.groesse || da && !fern) {
        // Von Hand geändert oder nicht von dieser App: Kopie behalten
        await schreiben(ordner, await freierName(ordner, 'Rechnungen eigene Änderungen', 'xlsx'), await da.arrayBuffer());
      }
      const x = excel(alle);
      await schreiben(ordner, EXCEL, x);
      stand.groesse = x.length; stand.form = form; merke();
      if (text !== fernText) await schreiben(ordner, DATEN, text);
    }
    const ziel = await ordner.getDirectoryHandle('Belege', { create: true });
    for (const r of alle) for (const [i, n] of (r.geloescht ? [] : r.belege ?? []).entries()) {
      const s = stamm(r) + (r.belege.length > 1 ? ` Seite ${i + 1}` : ''), alt = stand.belege[n];
      if (alt?.stamm === s) continue;
      const inhalt = await beleg(n);
      if (!inhalt) continue; // liegt auf einem anderen Gerät
      const name = await freierName(ziel, s, n.split('.').pop());
      await schreiben(ziel, name, inhalt);
      if (alt) await ziel.removeEntry(alt.datei).catch(() => {}); // selbst angelegt, nur umbenannt
      stand.belege[n] = { stamm: s, datei: name }; merke();
    }
    return alle;
  } catch (e) {
    if (e.name === 'NotFoundError') throw new Error('Der gewählte Ordner wurde nicht gefunden. Bitte in den Einstellungen neu wählen.');
    throw e;
  }
}
