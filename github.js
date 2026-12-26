// Abgleich mit einem privaten GitHub-Repository.
const JSON_DATEI = 'rechnungen.json', EXCEL_DATEI = 'Rechnungen.xlsx';
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
const ausB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

async function api(cfg, pfad, body) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${cfg.repo}${pfad}`, {
      method: body ? 'PUT' : 'GET', cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' },
    });
  } catch { throw new Error('GitHub ist nicht erreichbar. Beim nächsten Öffnen wird es erneut versucht.'); }
  if (r.ok) return r.json();
  if (r.status === 404 && !body && pfad) return null;
  const e = new Error({
    401: 'GitHub lehnt den Schlüssel ab. Er ist falsch oder abgelaufen.',
    403: 'Dem Schlüssel fehlt das Recht „Contents: Read and write“.',
    404: 'Repository nicht gefunden. Bitte Namen und Zugriff des Schlüssels prüfen.',
  }[r.status] ?? `GitHub meldet Fehler ${r.status}.`);
  e.status = r.status;
  throw e;
}

/** Vereinigt zwei Stände; je Rechnung gewinnt die jüngere Änderung. */
export function zusammenfuehren(a, b) {
  const m = new Map();
  for (const r of [...a, ...b]) { const v = m.get(r.id); if (!v || r.geaendert > v.geaendert) m.set(r.id, r); }
  return [...m.values()].sort((x, y) => x.id < y.id ? -1 : 1);
}

export async function abgleichen(cfg, holeLokal, excel, excelNeu = false) {
  const repo = await api(cfg, '');
  if (!repo.private) throw new Error('Dieses Repository ist öffentlich. Bitte in GitHub auf „Private“ stellen, vorher wird nichts hochgeladen.');
  for (let versuch = 0; ; versuch++) {
    const fern = await api(cfg, `/contents/${JSON_DATEI}`);
    const fernText = fern ? ausB64(fern.content) : '';
    const alle = zusammenfuehren(holeLokal(), fernText ? JSON.parse(fernText) : []);
    const text = JSON.stringify(alle, null, 1);
    if (text === fernText && !excelNeu) return alle;
    try {
      // Excel zuerst: scheitert danach die JSON-Datei, wird beim nächsten Mal beides neu geschrieben.
      const x = await api(cfg, `/contents/${EXCEL_DATEI}`);
      await api(cfg, `/contents/${EXCEL_DATEI}`, { message: 'Rechnungstabelle aktualisiert', content: b64(excel(alle)), sha: x?.sha });
      if (text !== fernText) await api(cfg, `/contents/${JSON_DATEI}`, { message: 'Rechnungsdaten aktualisiert', content: b64(new TextEncoder().encode(text)), sha: fern?.sha });
      return alle;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422 || versuch >= 2) throw e;
    }
  }
}

export async function belegHochladen(cfg, name, puffer) {
  try { await api(cfg, `/contents/belege/${name}`, { message: 'Beleg hinzugefügt', content: b64(new Uint8Array(puffer)) }); }
  catch (e) { if (e.status !== 422) throw e; } // 422: liegt schon dort
}

/** Holt einen Beleg zurück, der auf diesem Gerät fehlt; null, wenn er auch dort nicht liegt. */
export async function belegLaden(cfg, name) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/belege/${name}`, {
      cache: 'no-store', headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github.raw+json' },
    });
  } catch { throw new Error('Der Beleg liegt nicht auf diesem Gerät und GitHub ist gerade nicht erreichbar.'); }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Der Beleg konnte nicht von GitHub geladen werden (Fehler ${r.status}).`);
  return r.arrayBuffer();
}
