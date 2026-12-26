// Texterkennung im Browser. Bilder und PDFs verlassen das Gerät nicht.
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.js';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/';
let worker, melden = () => {};

const arbeiter = () => worker ??= (async () => {
  const mod = await import(TESSERACT);
  const T = mod.default ?? mod;
  return T.createWorker('deu', 1, { logger: m => m.status === 'recognizing text' && melden(m.progress) });
})().catch(e => { worker = null; throw e; });
async function ocr(canvas) {
  const w = await arbeiter();
  await w.setParameters({ tessedit_pageseg_mode: '6' }); // ein Block: Beschriftung und Betrag bleiben in einer Zeile
  return (await w.recognize(canvas)).data.text;
}

/** Briefkopf ein zweites Mal lesen: mit Spaltenerkennung, Originalfarben (helle Schrift auf farbigem Grund) und Schriftgröße. */
async function kopfLesen(quelle, b, h) {
  const f = Math.min(2400 / b, 2.5), c = leinwand(b * f, h * .45 * f), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(quelle, 0, 0, b, h * .45, 0, 0, c.width, c.height);
  const w = await arbeiter();
  const lies = async (bild, modus, sicher, massstab = 1) => {
    await w.setParameters({ tessedit_pageseg_mode: modus });
    const { data } = await w.recognize(bild, {}, { blocks: true });
    return (data.blocks ?? []).flatMap(b => b.paragraphs).flatMap(p => p.lines)
      .filter(l => l.confidence > sicher && l.text.trim().length > 2)
      .map(l => ({ t: l.text.trim(), hoehe: (l.bbox.y1 - l.bbox.y0) / massstab }));
  };
  const zeilen = await lies(c, '3', 40);
  // Oberer Rand verkleinert und mit umgekehrten Farben: findet große Logos, auch helle auf farbigen Balken
  const m = 900 / c.width, rand = leinwand(900, c.height * .5 * m), rx = rand.getContext('2d', { willReadFrequently: true });
  rx.imageSmoothingQuality = 'high';
  rx.drawImage(c, 0, 0, c.width, c.height * .5, 0, 0, rand.width, rand.height);
  const bild = rx.getImageData(0, 0, rand.width, rand.height), p = bild.data;
  // Papierhelligkeit örtlich messen (hellster Wert im Umkreis), damit Schatten nicht stören
  const B = rand.width, H = rand.height, K = 45, kb = Math.ceil(B / K), kh = Math.ceil(H / K);
  const grau = new Float32Array(B * H), hell = new Float32Array(kb * kh);
  for (let y = 0, n = 0; y < H; y++) for (let x = 0; x < B; x++, n++) {
    const v = grau[n] = p[n * 4] * .3 + p[n * 4 + 1] * .59 + p[n * 4 + 2] * .11, k = (y / K | 0) * kb + (x / K | 0);
    if (v > hell[k]) hell[k] = v;
  }
  const papier = hell.map((_, k) => {
    let h = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = k % kb + dx, y = (k / kb | 0) + dy;
      if (x >= 0 && x < kb && y >= 0 && y < kh) h = Math.max(h, hell[y * kb + x]);
    }
    return h;
  });
  for (let n = 0; n < grau.length; n++) {
    const k = ((n / B | 0) / K | 0) * kb + (n % B / K | 0);
    p[n * 4] = p[n * 4 + 1] = p[n * 4 + 2] = grau[n] > papier[k] * .75 ? 0 : 255;
  }
  rx.putImageData(bild, 0, 0);
  const dazu = async modus => {
    const schon = new Set(zeilen.map(z => z.t.toLowerCase()));
    zeilen.unshift(...(await lies(rand, modus, 70, m)).filter(z => !schon.has(z.t.toLowerCase())));
  };
  await dazu('3');
  await dazu('11');
  // Zusammenhängende Papierflächen löschen: übrig bleibt nur helle Schrift auf farbigem Grund
  const gesehen = new Uint8Array(B * H), stapel = [];
  for (let start = 0; start < B * H; start++) {
    if (gesehen[start] || p[start * 4]) continue;
    const flaeche = [];
    let links = B, rechts = 0;
    gesehen[start] = 1; stapel.push(start);
    while (stapel.length) {
      const n = stapel.pop(), x = n % B;
      flaeche.push(n); links = Math.min(links, x); rechts = Math.max(rechts, x);
      for (const [q, ok] of [[n - 1, x > 0], [n + 1, x < B - 1], [n - B, n >= B], [n + B, n < B * (H - 1)]])
        if (ok && !gesehen[q] && !p[q * 4]) { gesehen[q] = 1; stapel.push(q); }
    }
    if (rechts - links > B * .3) for (const n of flaeche) p[n * 4] = p[n * 4 + 1] = p[n * 4 + 2] = 255;
  }
  rx.putImageData(bild, 0, 0);
  await dazu('11');
  const mitte = zeilen.map(z => z.hoehe).sort((a, b) => a - b)[zeilen.length >> 1] || 1;
  return zeilen.map(z => ({ t: z.t, h: z.hoehe / mitte }));
}

function leinwand(b, h) { const c = document.createElement('canvas'); c.width = Math.round(b); c.height = Math.round(h); return c; }

/** Graustufen und Ausgleich von Schatten: jeder Punkt wird durch die Helligkeit seiner Umgebung geteilt. */
function aufbereiten(quelle, b, h) {
  const f = Math.min(2400 / Math.max(b, h), 2);
  const c = leinwand(b * f, h * f), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(quelle, 0, 0, c.width, c.height);
  const klein = leinwand(Math.max(1, c.width / 60), Math.max(1, c.height / 60)), kx = klein.getContext('2d');
  kx.imageSmoothingQuality = 'high'; kx.drawImage(c, 0, 0, klein.width, klein.height);
  const hg = leinwand(c.width, c.height), hx = hg.getContext('2d', { willReadFrequently: true });
  hx.imageSmoothingQuality = 'high'; hx.drawImage(klein, 0, 0, c.width, c.height);
  const bild = x.getImageData(0, 0, c.width, c.height), p = bild.data, q = hx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < p.length; i += 4) {
    const v = p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11, u = q[i] * .3 + q[i + 1] * .59 + q[i + 2] * .11;
    p[i] = p[i + 1] = p[i + 2] = Math.min(255, v / Math.max(u, 30) * 245);
  }
  x.putImageData(bild, 0, 0);
  return c;
}

function bildLaden(datei) {
  return new Promise((ok, fehler) => {
    const i = new Image(), url = URL.createObjectURL(datei);
    i.onload = () => { ok(i); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    i.onerror = () => fehler(new Error('Dieses Bild kann nicht geöffnet werden.'));
    i.src = url;
  });
}

async function pdfOeffnen(data) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise;
}

/** Zeigt einen gespeicherten Beleg Seite für Seite; zeige() gibt false zurück, wenn nicht mehr gebraucht. */
export async function belegZeigen(puffer, istPdf, zeige) {
  if (!istPdf) { zeige(await bildLaden(new Blob([puffer], { type: 'image/jpeg' }))); return; }
  const doc = await pdfOeffnen(puffer.slice(0)); // Kopie: pdf.js gibt den Speicher an seinen Worker ab
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const seite = await doc.getPage(n), grund = seite.getViewport({ scale: 1 });
      const ansicht = seite.getViewport({ scale: 1600 / Math.max(grund.width, grund.height * .7) });
      const c = leinwand(ansicht.width, ansicht.height);
      await seite.render({ canvasContext: c.getContext('2d'), viewport: ansicht }).promise;
      if (zeige(c) === false) return;
    }
  } finally { doc.destroy(); }
}

async function pdfLesen(datei, status, vorschau, kopf) {
  const doc = await pdfOeffnen(await datei.arrayBuffer());
  const texte = [];
  for (let n = 1; n <= Math.min(doc.numPages, 10); n++) {
    const seite = await doc.getPage(n);
    const ansicht = seite.getViewport({ scale: 2.5 });
    const c = leinwand(ansicht.width, ansicht.height);
    await seite.render({ canvasContext: c.getContext('2d'), viewport: ansicht }).promise;
    if (n === 1 && !kopf.length) { status('Briefkopf wird gelesen'); kopf.push(...await kopfLesen(c, c.width, c.height)); }
    vorschau(c);
    // Wörter nach Höhe zu Zeilen zusammensetzen, damit Beschriftung und Betrag zusammenbleiben
    const zeilen = [];
    for (const t of (await seite.getTextContent()).items) {
      if (!t.str?.trim()) continue;
      const [x, y] = [t.transform[4], t.transform[5]];
      let z = zeilen.find(z => Math.abs(z.y - y) < 3);
      if (!z) zeilen.push(z = { y, teile: [] });
      z.teile.push({ x, ende: x + t.width, s: t.str });
    }
    const text = zeilen.sort((a, b) => b.y - a.y).map(z => {
      let s = '', ende = null;
      for (const t of z.teile.sort((a, b) => a.x - b.x)) {
        if (ende !== null) s += t.x - ende > 12 ? '   ' : t.x - ende > .8 ? ' ' : '';
        s += t.s; ende = t.ende;
      }
      return s;
    }).join('\n');
    if (text.replace(/\s/g, '').length > 60) texte.push(text);
    else { status(`Seite ${n} wird gelesen`); texte.push(await ocr(aufbereiten(c, c.width, c.height))); }
  }
  return texte.join('\n');
}

/**
 * Apotheken-Rezepte: Betrag steht rechts in Kästchen/Spalten. Mehrere Durchgänge nur mit Ziffern,
 * verschiedene Größen und Filter (Blau- und Rotdruck ausblenden); gezählt wird, welcher Betrag wie oft vorkommt.
 */
export async function ziffernLesen(dateien, status) {
  const w = await arbeiter(), funde = [];
  try {
    for (const d of dateien) {
      if (d.type === 'application/pdf' || /\.pdf$/i.test(d.name)) continue;
      status?.('Rezeptbetrag wird gelesen');
      const b = await bildLaden(d), W = b.naturalWidth, H = b.naturalHeight;
      for (const f of [1, .7]) {
        const fx = Math.min(f, 2000 / (W * .45));
        const c = leinwand(W * .45 * fx, H * .5 * fx), x = c.getContext('2d', { willReadFrequently: true });
        x.imageSmoothingQuality = 'high';
        x.drawImage(b, W * .55, H * .1, W * .45, H * .5, 0, 0, c.width, c.height);
        const roh = x.getImageData(0, 0, c.width, c.height);
        for (const kanal of ['max', 'rot']) {
          const bild = new ImageData(new Uint8ClampedArray(roh.data), c.width, c.height), p = bild.data;
          for (let j = 0; j < p.length; j += 4) {
            const v = kanal === 'max' ? Math.max(p[j], p[j + 1], p[j + 2]) : p[j];
            const [u, o] = kanal === 'max' ? [80, 140] : [90, 150];
            p[j] = p[j + 1] = p[j + 2] = v > o ? 255 : v < u ? 0 : (v - u) * 255 / (o - u);
          }
          x.putImageData(bild, 0, 0);
          for (const modus of ['6', '11']) {
            await w.setParameters({ tessedit_pageseg_mode: modus, tessedit_char_whitelist: '0123456789,.' });
            funde.push((await w.recognize(c)).data.text);
          }
        }
      }
    }
  } finally { await w.setParameters({ tessedit_char_whitelist: '' }); }
  return funde;
}

export async function dateienLesen(dateien, status, fortschritt, vorschau) {
  melden = fortschritt;
  const texte = [], kopf = [];
  for (const [i, d] of dateien.entries()) {
    const wo = dateien.length > 1 ? `Seite ${i + 1} von ${dateien.length}` : 'Rechnung';
    status(`${wo} wird gelesen`);
    if (d.type === 'application/pdf' || /\.pdf$/i.test(d.name)) texte.push(await pdfLesen(d, status, vorschau, kopf));
    else {
      const b = await bildLaden(d);
      const v = leinwand(b.naturalWidth * Math.min(1, 1400 / b.naturalWidth), b.naturalHeight * Math.min(1, 1400 / b.naturalWidth));
      v.getContext('2d').drawImage(b, 0, 0, v.width, v.height);
      vorschau(v);
      texte.push(await ocr(aufbereiten(b, b.naturalWidth, b.naturalHeight)));
      if (!kopf.length) { status('Briefkopf wird gelesen'); kopf.push(...await kopfLesen(b, b.naturalWidth, b.naturalHeight)); }
    }
  }
  return { text: texte.join('\n'), kopf };
}
