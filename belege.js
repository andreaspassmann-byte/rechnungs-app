// Zwischenspeicher für Belege, bis sie zu GitHub hochgeladen sind.
const db = () => new Promise((ok, f) => {
  const r = indexedDB.open('rechnungen', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('belege');
  r.onsuccess = () => ok(r.result); r.onerror = () => f(r.error);
});
async function tun(modus, fn) {
  const d = await db();
  try {
    return await new Promise((ok, f) => {
      const t = d.transaction('belege', modus), r = fn(t.objectStore('belege'));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => f(t.error);
    });
  } finally { d.close(); }
}
export const merken = (name, puffer) => tun('readwrite', s => s.put(puffer, name));
export const holen = name => tun('readonly', s => s.get(name));
export const entfernen = name => tun('readwrite', s => s.delete(name));
export const wartende = () => tun('readonly', s => s.getAllKeys());

/** Fotos derselben Rechnung werden zu einer kleinen PDF (Graustufen, Schatten entfernt), PDFs bleiben unverändert. */
export async function belegeErstellen(dateien) {
  const ergebnis = [], seiten = [];
  for (const d of dateien) {
    if (d.type === 'application/pdf' || /\.pdf$/i.test(d.name)) { ergebnis.push({ endung: 'pdf', puffer: await d.arrayBuffer() }); continue; }
    if (!seiten.length) ergebnis.push(null);
    seiten.push(await seiteAusFoto(d));
  }
  const platz = ergebnis.indexOf(null);
  if (platz >= 0) ergebnis[platz] = { endung: 'pdf', puffer: pdfAusSeiten(seiten) };
  return ergebnis;
}

async function seiteAusFoto(datei) {
  const url = URL.createObjectURL(datei);
  try {
    const i = new Image(); i.src = url; await i.decode();
    const f = Math.min(1, 1650 / Math.max(i.naturalWidth, i.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(i.naturalWidth * f); c.height = Math.round(i.naturalHeight * f);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
    x.drawImage(i, 0, 0, c.width, c.height);
    // Papierhelligkeit je Block schätzen (hellster Wert, also ohne Schrift) und herausrechnen: entfernt Schatten, Papier wird weiß.
    const bild = x.getImageData(0, 0, c.width, c.height), p = bild.data, W = c.width, H = c.height, B = 24;
    const bw = Math.ceil(W / B), bh = Math.ceil(H / B), max = new Float32Array(bw * bh), grau = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let z = 0; z < W; z++) {
      const j = (y * W + z) * 4, v = p[j] * .3 + p[j + 1] * .59 + p[j + 2] * .11, k = ((y / B) | 0) * bw + ((z / B) | 0);
      grau[y * W + z] = v; if (v > max[k]) max[k] = v;
    }
    const hg = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let z = 0; z < bw; z++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const yy = y + dy, zz = z + dz;
        if (yy >= 0 && yy < bh && zz >= 0 && zz < bw && max[yy * bw + zz] > m) m = max[yy * bw + zz];
      }
      hg[y * bw + z] = m;
    }
    for (let y = 0; y < H; y++) {
      const fy = Math.min(Math.max(y / B - .5, 0), bh - 1), y0 = fy | 0, y1 = Math.min(y0 + 1, bh - 1), ty = fy - y0;
      for (let z = 0; z < W; z++) {
        const fz = Math.min(Math.max(z / B - .5, 0), bw - 1), z0 = fz | 0, z1 = Math.min(z0 + 1, bw - 1), tz = fz - z0;
        const u = (hg[y0 * bw + z0] * (1 - tz) + hg[y0 * bw + z1] * tz) * (1 - ty) + (hg[y1 * bw + z0] * (1 - tz) + hg[y1 * bw + z1] * tz) * ty;
        // Dunkle Flächen (Logos, Balken) nicht aufhellen: nur echtes Papier (hell) wird ausgeglichen.
        let w = grau[y * W + z] / Math.max(u, 150) * 255;
        w = w > 235 ? 255 : w * 255 / 235;
        const j = (y * W + z) * 4; p[j] = p[j + 1] = p[j + 2] = w;
      }
    }
    x.putImageData(bild, 0, 0);
    const b = await new Promise((ok, n) => c.toBlob(z => z ? ok(z) : n(new Error('Bild nicht speicherbar')), 'image/jpeg', .6));
    return { breite: c.width, hoehe: c.height, jpeg: new Uint8Array(await b.arrayBuffer()) };
  } finally { URL.revokeObjectURL(url); }
}

/** Minimale PDF: eine A4-breite Seite je Foto, das JPEG wird unverändert eingebettet. */
function pdfAusSeiten(seiten) {
  const enc = new TextEncoder(), teile = [], lage = [];
  let laenge = 0;
  const raus = x => { const b = typeof x === 'string' ? enc.encode(x) : x; teile.push(b); laenge += b.length; };
  const obj = (nr, ...inhalt) => { lage[nr] = laenge; raus(`${nr} 0 obj\n`); inhalt.forEach(raus); raus('\nendobj\n'); };
  raus('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const kinder = seiten.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kinder}] /Count ${seiten.length} >>`);
  seiten.forEach((s, i) => {
    const n = 3 + i * 3, b = 595.28, h = +(b * s.hoehe / s.breite).toFixed(2);
    const zeichnen = `q ${b} 0 0 ${h} 0 0 cm /Bild Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${b} ${h}] /Resources << /XObject << /Bild ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${zeichnen.length} >>\nstream\n${zeichnen}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${s.breite} /Height ${s.hoehe} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.jpeg.length} >>\nstream\n`, s.jpeg, '\nendstream');
  });
  const anzahl = 3 + seiten.length * 3, xref = laenge;
  raus(`xref\n0 ${anzahl}\n0000000000 65535 f \n` + lage.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  raus(`trailer\n<< /Size ${anzahl} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(laenge); let p = 0;
  for (const t of teile) { out.set(t, p); p += t.length; }
  return out.buffer;
}
