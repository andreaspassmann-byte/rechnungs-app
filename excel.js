// Erzeugt eine .xlsx-Datei ohne fremde Bibliothek (unkomprimiertes ZIP mit Excel-XML).
import { stellen, einstellungen } from './konfig.js?v=3';
const enc = new TextEncoder();
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

function zip(dateien) {
  const teile = [], verzeichnis = [];
  let offset = 0;
  for (const [name, inhalt] of dateien) {
    const n = enc.encode(name), d = enc.encode(inhalt), crc = crc32(d);
    const kopf = (sig, zentral) => {
      const v = new DataView(new ArrayBuffer(zentral ? 46 : 30));
      let p = 0;
      const u16 = x => { v.setUint16(p, x, true); p += 2; }, u32 = x => { v.setUint32(p, x, true); p += 4; };
      u32(sig); if (zentral) u16(20);
      u16(20); u16(0x0800); u16(0); u16(0); u16(0x21);
      u32(crc); u32(d.length); u32(d.length); u16(n.length); u16(0);
      if (zentral) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
      return new Uint8Array(v.buffer);
    };
    verzeichnis.push(kopf(0x02014b50, true), n);
    teile.push(kopf(0x04034b50, false), n, d);
    offset += 30 + n.length + d.length;
  }
  const laenge = verzeichnis.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, dateien.length, true); e.setUint16(10, dateien.length, true);
  e.setUint32(12, laenge, true); e.setUint32(16, offset, true);
  const alle = [...teile, ...verzeichnis, new Uint8Array(e.buffer)];
  const out = new Uint8Array(alle.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const t of alle) { out.set(t, p); p += t.length; }
  return out;
}

const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const serial = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5) + 25569;

/** Was für eine erledigte Rechnung noch fehlt; eine Erstattung von 0 € gilt als Antwort. */
export const fehlend = r => [...stellen().filter(([f]) => r[f] == null).map(([, n]) => n), !r.bezahlt && 'Bezahlung'].filter(Boolean);
/** Ampel: 2 rot (noch nicht bezahlt), 1 gelb (bezahlt, Erstattung fehlt), 0 grün (alles erledigt). */
export const ampel = r => !r.bezahlt ? 2 : fehlend(r).length ? 1 : 0;
export const eigen = r => (r.betrag ?? 0) - stellen().reduce((s, [f]) => s + (r[f] ?? 0), 0);

export function excelErzeugen(rechnungen) {
  const text = (ref, s, stil) => `<c r="${ref}" s="${stil}" t="inlineStr"><is><t xml:space="preserve">${esc(s)}</t></is></c>`;
  const zahl = (ref, n, stil) => n == null || n === '' ? `<c r="${ref}" s="${stil}"/>` : `<c r="${ref}" s="${stil}"><v>${n}</v></c>`;
  const st = stellen(), B = i => 'ABCDEFGHIJ'[i];
  // Spalte „Person“ nur, wenn Personen eingerichtet sind oder schon vorkommen
  const p = einstellungen().personen.length || rechnungen.some(r => r.person) ? 1 : 0, n = 4 + p + st.length;
  const kopf = ['Rechnungssteller', ...(p ? ['Person'] : []), 'Rechnungsdatum', 'Rechnungsbetrag', 'Zu zahlen bis', ...st.map(([, name]) => `${name} erstattet`), 'Eigenanteil', 'Bezahlt am', 'Status'];
  const zeilen = [`<row r="1" ht="22" customHeight="1">${kopf.map((k, i) => text(B(i) + 1, k, 1)).join('')}</row>`];
  rechnungen.forEach((r, i) => {
    const z = i + 2;
    zeilen.push(`<row r="${z}">${text('A' + z, r.name, 0)}${p ? text('B' + z, r.person ?? '', 0) : ''}${zahl(B(1 + p) + z, r.datum && serial(r.datum), 2)}${zahl(B(2 + p) + z, r.betrag, 3)}${zahl(B(3 + p) + z, r.faellig && serial(r.faellig), 2)}${st.map(([f], k) => zahl(B(4 + p + k) + z, r[f], 3)).join('')}<c r="${B(n)}${z}" s="3"><f>${B(2 + p)}${z}${st.map((_, k) => `-${B(4 + p + k)}${z}`).join('')}</f><v>${Math.round(eigen(r) * 100) / 100}</v></c>${zahl(B(n + 1) + z, r.bezahlt && serial(r.bezahlt), 2)}${text(B(n + 2) + z, '●', 4 + ampel(r))}</row>`);
  });
  const ende = rechnungen.length + 1;
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const P = 'http://schemas.openxmlformats.org/package/2006';
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${T}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="Rechnungen" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Rechnungen!$A$1:$${B(n + 2)}$${ende}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>${['2E9E57', 'E5B000', 'D0342C'].map(f => `<font><sz val="14"/><color rgb="FF${f}"/><name val="Calibri"/></font>`).join('')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E79"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>${[2, 3, 4].map(f => `<xf numFmtId="0" fontId="${f}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`).join('')}</cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="38" customWidth="1"/>${p ? '<col min="2" max="2" width="16" customWidth="1"/>' : ''}<col min="${2 + p}" max="${4 + p}" width="19" customWidth="1"/><col min="${5 + p}" max="${n + 1}" width="30" customWidth="1"/><col min="${n + 2}" max="${n + 2}" width="16" customWidth="1"/><col min="${n + 3}" max="${n + 3}" width="10" customWidth="1"/></cols><sheetData>${zeilen.join('')}</sheetData><autoFilter ref="A1:${B(n + 2)}${ende}"/></worksheet>`],
  ]);
}
