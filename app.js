import { rechnungLesen, betragLesen, istRezept } from './parser.js?v=3';
import { personFinden } from './personen.js?v=3';
import { einstellungen, einstellungenSpeichern, eingerichtet, stellen, namenLesen } from './konfig.js?v=3';
import * as ordner from './ordner.js?v=3';
import { excelErzeugen, ampel, fehlend, eigen } from './excel.js?v=3';
import { abgleichen, zusammenfuehren, belegHochladen, belegLaden } from './github.js?v=3';
import { dateienLesen, ziffernLesen, belegZeigen } from './scan.js?v=3';
import { merken, holen, entfernen, wartende, belegeErstellen } from './belege.js?v=3';

const $ = id => document.getElementById(id);
const VERSION = 3;
const EXCEL_FORM = 1; // hochzählen, wenn sich der Aufbau der Tabelle ändert: sie wird dann einmal neu erzeugt
const DATEN = 'rechnungen.daten', GITHUB = 'rechnungen.github', HOCHGELADEN = 'rechnungen.hochgeladen', EXCEL_STAND = 'rechnungen.excelForm';
const euro = n => n == null ? 'offen' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const tag = d => d ? d.split('-').reverse().join('.') : '–';
const heute = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
function zahlung(r) {
  if (r.bezahlt) return ['ok', `Bezahlt am ${tag(r.bezahlt)}`];
  if (r.faellig && r.faellig < heute()) return ['rot', `Nicht bezahlt, fällig seit ${tag(r.faellig)}`];
  return ['offen', r.faellig ? `Noch nicht bezahlt, fällig am ${tag(r.faellig)}` : 'Noch nicht bezahlt'];
}
const laden = (k, sonst) => JSON.parse(localStorage.getItem(k) ?? 'null') ?? sonst;
const automatisch = () => einstellungen().ort !== 'teilen';
const excelForm = () => JSON.stringify([EXCEL_FORM, stellen(), einstellungen().personen]);

const holeAlle = () => laden(DATEN, []);
const aktive = (alle = holeAlle()) => alle.filter(r => !r.geloescht).sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? '') || (a.id < b.id ? 1 : -1));
const excelVon = alle => excelErzeugen(aktive(alle));
let aktuell = null, quellen = [], erkannt = '', scanNr = 0, warnungFuer = '';

function zeige(el, text) { el.textContent = text ?? ''; el.hidden = !text; }

// Filter passend zur Ampel; null zeigt alle
const FILTER = [['Alle', null], ['Nicht bezahlt', 2, 'rot'], ['Geld fehlt', 1, 'gelb'], ['Erledigt', 0, 'gruen']];
let stufe = null, wer = null; // wer: null alle, '' ohne Zuordnung
function filterZeichnen(rechnungen) {
  FILTER.forEach(([titel, wert, farbe], i) => {
    let k = $('filter').children[i];
    if (!k) {
      k = document.createElement('button'); k.type = 'button';
      if (farbe) { const p = document.createElement('i'); p.className = 'ampel ' + farbe; k.append(p); }
      k.append(document.createElement('span'));
      k.onclick = () => { stufe = wert; zeichnen(); };
      $('filter').append(k);
    }
    k.lastChild.textContent = `${titel} (${wert == null ? rechnungen.length : rechnungen.filter(r => ampel(r) === wert).length})`;
    k.setAttribute('aria-pressed', stufe === wert);
  });
}

/** Eingetragene Personen und solche, die nur noch an früheren Rechnungen stehen. */
const allePersonen = alle => [...new Set([...einstellungen().personen, ...alle.map(r => r.person).filter(Boolean)])];
function personenZeichnen(alle) {
  const namen = allePersonen(alle), ohne = alle.some(r => !r.person);
  if (wer === '' && !ohne || wer && !namen.includes(wer) || !namen.length) wer = null;
  $('werFeld').hidden = !alle.length || !namen.length;
  $('werFilter').replaceChildren(...[['Alle Personen', null], ...namen.map(p => [p, p]), ...(ohne ? [['Ohne Person', '']] : [])].map(([titel, wert]) => {
    const o = new Option(titel, wert == null ? 'alle' : `=${wert}`); o.selected = wer === wert; return o;
  }));
}

function zeichnen() {
  const alle = aktive(), filter = $('suche').value.trim().toLowerCase();
  personenZeichnen(alle);
  const gesucht = alle.filter(r => r.name.toLowerCase().includes(filter) && (wer == null || (r.person ?? '') === wer));
  const sichtbar = gesucht.filter(r => stufe == null || ampel(r) === stufe);
  filterZeichnen(gesucht);
  $('filter').hidden = !alle.length; $('keine').hidden = !alle.length || !!sichtbar.length;
  $('leer').hidden = $('summen').hidden = $('leiste').hidden = false;
  if (alle.length) $('leer').hidden = true; else $('summen').hidden = $('leiste').hidden = true;

  const summe = f => sichtbar.reduce((s, r) => s + (f(r) ?? 0), 0);
  $('summen').replaceChildren(...[['Rechnungen', r => r.betrag], ...stellen().map(([f, n]) => [n, r => r[f]]), ['Eigenanteil', eigen], ['Noch zu zahlen', r => r.bezahlt ? 0 : r.betrag]].map(([t, f]) => {
    const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd');
    a.textContent = t; b.textContent = euro(summe(f)); d.append(a, b); return d;
  }));

  $('liste').replaceChildren(...sichtbar.map(r => {
    const li = document.createElement('li'), k = document.createElement('button');
    const kopf = document.createElement('div'); kopf.className = 'kopf';
    for (const t of [r.name, euro(r.betrag)]) { const s = document.createElement('span'); s.textContent = t; kopf.append(s); }
    const punkt = document.createElement('i'), fehlt = fehlend(r);
    punkt.className = 'ampel ' + ['gruen', 'gelb', 'rot'][ampel(r)];
    punkt.setAttribute('role', 'img'); punkt.title = fehlt.length ? `Fehlt: ${fehlt.join(', ')}` : 'Alles erledigt'; punkt.setAttribute('aria-label', punkt.title);
    kopf.prepend(punkt);
    const werte = document.createElement('div'); werte.className = 'werte';
    for (const [t, w] of [['Rechnungsdatum', tag(r.datum)], ['Zu zahlen bis', tag(r.faellig)], ...stellen().map(([f, n]) => [n, euro(r[f])]), ['Eigenanteil', euro(eigen(r))]]) {
      const s = document.createElement('span'), b = document.createElement('b'); b.textContent = t; s.append(b, w); werte.append(s);
    }
    const [art, text] = zahlung(r), st = document.createElement('p');
    st.className = 'zahlung ' + art; st.textContent = text;
    if (r.person) { const p = document.createElement('p'); p.className = 'person'; p.textContent = `Für ${r.person}`; k.append(kopf, p, werte, st); }
    else k.append(kopf, werte, st); k.onclick = () => oeffnen(r); li.append(k); return li;
  }));
  $('namen').replaceChildren(...[...new Set(alle.map(r => r.name))].map(n => new Option(n, n)));
  const auto = automatisch();
  $('excel').hidden = auto; $('abgleich').hidden = !auto;
  $('teilen').textContent = auto ? 'Beleg teilen' : 'Tabelle und Beleg ablegen';
  const e = einstellungen();
  $('kasseText').textContent = `${e.kasse} erstattet in €`; $('beihilfeText').textContent = `${e.beihilfe} erstattet in €`;
  $('beihilfeFeld').hidden = !e.beihilfe;
}

/* ---------- Formular ---------- */
const alsText = n => n == null ? '' : n.toLocaleString('de-DE', { minimumFractionDigits: 2, useGrouping: false });

const personWahl = () => document.querySelector('[name=person]:checked')?.value ?? '';
const personSetzen = p => document.querySelectorAll('[name=person]').forEach(x => { x.checked = x.value === p; });
function personenKnoepfe(dazu) {
  const namen = [...new Set([...einstellungen().personen, ...(dazu ? [dazu] : [])])];
  $('personenFeld').hidden = !namen.length;
  $('personen').replaceChildren(...namen.map(p => {
    const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span');
    i.type = 'radio'; i.name = 'person'; i.value = p; s.textContent = p; l.append(i, s); return l;
  }));
  // Bei nur einer Person gibt es nichts zu wählen
  personSetzen(dazu || (namen.length === 1 ? namen[0] : ''));
}

function fuellen(r) {
  personenKnoepfe(r.person);
  for (const f of ['name', 'datum', 'faellig']) $(f).value = r[f] ?? '';
  for (const f of ['betrag', 'kasse', 'beihilfe']) $(f).value = alsText(r[f]);
  eigenZeigen();
  $('bezahltHaken').checked = !!r.bezahlt; $('bezahlt').value = r.bezahlt ?? ''; $('bezahltFeld').hidden = !r.bezahlt;
}
function eigenZeigen() { $('eigen').textContent = euro(eigen({ betrag: betragLesen($('betrag').value), kasse: betragLesen($('kasse').value), beihilfe: betragLesen($('beihilfe').value) })); }

function oeffnen(r) {
  aktuell = r ?? null; quellen = []; erkannt = ''; $('vorschlaege').replaceChildren(); scanNr++; warnungFuer = '';
  $('formTitel').textContent = r ? 'Rechnung bearbeiten' : 'Neue Rechnung';
  $('loeschen').hidden = !r;
  $('teilen').hidden = $('ansehen').hidden = !r?.belege?.length;
  $('loeschen').textContent = 'Löschen';
  $('vorschau').replaceChildren(); $('lesen').hidden = true;
  zeige($('formHinweis')); zeige($('zielHinweis'));
  fuellen(r ?? {});
  $('formDialog').showModal();
}

async function scannen(input) {
  const dateien = [...input.files];
  input.value = '';
  if (!dateien.length) return;
  oeffnen();
  quellen = dateien;
  const nr = scanNr, gilt = () => nr === scanNr && $('formDialog').open;
  $('formTitel').textContent = 'Rechnung prüfen';
  $('lesen').hidden = false; $('balken').removeAttribute('value');
  try {
    const { text, kopf } = await dateienLesen(dateien,
      t => { if (gilt()) $('lesenText').textContent = t; },
      p => { if (gilt()) $('balken').value = p; },
      c => { if (gilt()) { c.onclick = () => c.classList.toggle('gross'); $('vorschau').append(c); } });
    if (!gilt()) return;
    const ziffern = istRezept(text) ? await ziffernLesen(dateien, t => { if (gilt()) $('lesenText').textContent = t; }) : [];
    if (!gilt()) return;
    const e = rechnungLesen(text, kopf,
      aktive().filter(r => r.erkannt).sort((a, b) => b.geaendert.localeCompare(a.geaendert)), ziffern);
    erkannt = e.arztFehlt ? '' : e.erkannt;
    if (e.vorschlaege.length > 1) $('vorschlaege').replaceChildren(...e.vorschlaege.map(v => {
      const k = document.createElement('button'); k.type = 'button'; k.textContent = v;
      k.onclick = () => { $('name').value = v; }; return k;
    }));
    // Was inzwischen von Hand eingetragen wurde, bleibt stehen.
    for (const f of ['name', 'datum', 'faellig']) if (!$(f).value && e[f]) $(f).value = e[f];
    if (!personWahl()) personSetzen(personFinden(text, einstellungen().personen));
    if (!$('betrag').value) $('betrag').value = alsText(e.betrag);
    eigenZeigen();
    if (e.faelligTage) zeige($('zielHinweis'), `Zahlungsziel berechnet: Rechnungsdatum plus ${e.faelligTage} Tage.`);
    const fehlt = [['name', 'Rechnungssteller'], ['datum', 'Rechnungsdatum'], ['betrag', 'Rechnungsbetrag'], ...(e.rezept ? [] : [['faellig', 'Zahlungsziel']])].filter(([f]) => !$(f).value).map(x => x[1]);
    if (!$('personenFeld').hidden && !personWahl()) fehlt.unshift('Person');
    if (e.rezept) zeige($('formHinweis'), `Apotheken-Rezept erkannt. ${$('betrag').value ? 'Bitte den Betrag mit dem Rezept vergleichen.' : 'Den Betrag (oft von Hand geschrieben) bitte selbst eintragen.'}${fehlt.filter(f => f !== 'Rechnungsbetrag').length ? ` Außerdem fehlt: ${fehlt.filter(f => f !== 'Rechnungsbetrag').join(', ')}.` : ''}`);
    else zeige($('formHinweis'), e.arztFehlt ? `Abrechnungsstelle ${e.erkannt} erkannt, aber nicht der Arzt. Bitte beim Rechnungssteller ergänzen und die übrigen Werte prüfen.` : fehlt.length ? `Nicht erkannt: ${fehlt.join(', ')}. Bitte ergänzen und die übrigen Werte prüfen.` : 'Bitte die erkannten Werte mit der Rechnung vergleichen.');
  } catch (e) {
    console.error(e);
    if (gilt()) zeige($('formHinweis'), 'Die Rechnung konnte nicht gelesen werden. Prüfe die Internetverbindung oder trage die Werte von Hand ein.');
  } finally { if (gilt()) $('lesen').hidden = true; }
}

function ablegen(r) {
  r.geaendert = new Date().toISOString();
  localStorage.setItem(DATEN, JSON.stringify(zusammenfuehren(holeAlle().filter(x => x.id !== r.id), [r])));
  $('formDialog').close(); zeichnen(); sichern();
  if (r.belege?.length && !automatisch()) { letzte = r; $('ablage').hidden = false; $('ablageKnopf').focus(); }
  else $('ablage').hidden = true;
}

let speichert = false;
$('form').onsubmit = async ev => {
  ev.preventDefault();
  if (speichert) return;
  const r = { id: aktuell?.id ?? Date.now().toString(36) + '-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36), name: $('name').value.trim(), datum: $('datum').value || null, faellig: $('faellig').value || null };
  if (aktuell?.erkannt || erkannt) r.erkannt = aktuell?.erkannt || erkannt;
  if (aktuell?.belege) r.belege = aktuell.belege;
  if (!r.name) { zeige($('formHinweis'), 'Bitte den Rechnungssteller eintragen.'); return $('name').focus(); }
  if (!$('personenFeld').hidden) {
    r.person = personWahl();
    if (!r.person) { zeige($('formHinweis'), 'Bitte auswählen, für wen die Rechnung ist.'); return document.querySelector('[name=person]').focus(); }
  }
  for (const [f, t] of [['betrag', 'Rechnungsbetrag'], ...stellen().map(([f, n]) => [f, `Betrag „${n}“`])]) {
    r[f] = betragLesen($(f).value);
    if (r[f] == null && ($(f).value.trim() || f === 'betrag')) { zeige($('formHinweis'), `Bitte den ${t} als Zahl eintragen, zum Beispiel 123,45.`); return $(f).focus(); }
  }
  if (!einstellungen().beihilfe) r.beihilfe = aktuell?.beihilfe ?? null; // ausgeblendet, aber nicht verlieren
  r.bezahlt = null;
  if ($('bezahltHaken').checked) {
    if (!$('bezahlt').value) { zeige($('formHinweis'), 'Bitte eintragen, wann du die Rechnung bezahlt hast.'); return $('bezahlt').focus(); }
    r.bezahlt = $('bezahlt').value;
  }
  const schluessel = JSON.stringify([r.name, r.datum, r.betrag]);
  if (!aktuell && warnungFuer !== schluessel && aktive().some(x => x.datum === r.datum && x.betrag === r.betrag)) {
    warnungFuer = schluessel;
    $('formHinweis').scrollIntoView({ block: 'center' });
    return zeige($('formHinweis'), 'Eine Rechnung mit diesem Datum und Betrag gibt es schon. Zum trotzdem Speichern noch einmal auf „Speichern“ tippen.');
  }
  if (quellen.length) {
    speichert = true;
    try {
      const namen = [];
      for (const [i, { endung, puffer }] of (await belegeErstellen(quellen)).entries()) {
        const n = `${r.id}-${i + 1}.${endung}`;
        await merken(n, puffer); namen.push(n);
      }
      r.belege = namen;
    } catch (e) {
      console.error(e); quellen = [];
      return zeige($('formHinweis'), 'Der Beleg konnte nicht abgelegt werden. Noch einmal „Speichern“ sichert nur die Werte.');
    } finally { speichert = false; }
  }
  ablegen(r);
};
$('loeschen').onclick = () => {
  if ($('loeschen').textContent === 'Löschen') return $('loeschen').textContent = 'Wirklich löschen?';
  ablegen({ id: aktuell.id, geloescht: true });
};
for (const f of ['betrag', 'kasse', 'beihilfe']) $(f).oninput = eigenZeigen;
$('bezahltHaken').onchange = () => {
  const an = $('bezahltHaken').checked;
  $('bezahltFeld').hidden = !an;
  $('bezahlt').value = an ? ($('bezahlt').value || heute()) : '';
};
$('kamera').onchange = e => scannen(e.target);
$('datei').onchange = e => scannen(e.target);
$('manuell').onclick = () => oeffnen();
$('suche').oninput = zeichnen;
$('werFilter').onchange = () => { const w = $('werFilter').value; wer = w === 'alle' ? null : w.slice(1); zeichnen(); };
document.querySelectorAll('[data-zu]').forEach(b => b.onclick = () => b.closest('dialog').close());

/* ---------- Beleg ansehen ---------- */
let ansichtNr = 0;
async function belegHolen(n) {
  const da = await holen(n).catch(() => null), cfg = laden(GITHUB);
  if (da || !cfg) return da;
  const puffer = await belegLaden(cfg, n);
  if (puffer) try {
    await merken(n, puffer); // fürs nächste Mal, auch ohne Internet
    localStorage.setItem(HOCHGELADEN, JSON.stringify([...new Set([...laden(HOCHGELADEN, []), n])]));
  } catch (e) { console.error(e); }
  return puffer;
}
$('ansehen').onclick = async () => {
  const r = aktuell, nr = ++ansichtNr, gilt = () => nr === ansichtNr && $('belegDialog').open;
  $('belegTitel').textContent = r.name; $('belegSeiten').replaceChildren();
  zeige($('belegHinweis'), 'Beleg wird geladen …');
  $('belegDialog').showModal();
  let fehlt = 0;
  try {
    for (const n of r.belege) {
      const puffer = await belegHolen(n);
      if (!gilt()) return;
      if (!puffer) { fehlt++; continue; }
      await belegZeigen(puffer, n.endsWith('.pdf'), seite => {
        if (!gilt()) return false;
        const k = document.createElement('div'); k.tabIndex = 0; k.setAttribute('role', 'button');
        k.onkeydown = ev => { if (ev.key === 'Enter') k.click(); };
        k.setAttribute('aria-label', `Seite ${$('belegSeiten').children.length + 1}, antippen zum Vergrößern`);
        k.onclick = () => k.classList.toggle('gross');
        k.append(seite); $('belegSeiten').append(k); zeige($('belegHinweis'));
      });
      if (!gilt()) return;
    }
    if (fehlt) zeige($('belegHinweis'), laden(GITHUB) ? 'Ein Beleg wurde weder auf diesem Gerät noch auf GitHub gefunden.' : 'Der Beleg liegt nicht auf diesem Gerät. Du findest ihn dort, wo du ihn abgelegt hast.');
  } catch (e) {
    console.error(e);
    if (gilt()) zeige($('belegHinweis'), /[Bb]eleg/.test(e.message) ? e.message : 'Der Beleg kann nicht angezeigt werden. Prüfe die Internetverbindung und versuche es noch einmal.');
  }
};
$('belegDialog').onclose = () => { ansichtNr++; $('belegSeiten').replaceChildren(); };

/* ---------- Excel und Belege von Hand ablegen (Teilen-Menü oder Download) ---------- */
let letzte = null;
const dateiname = s => String(s).replace(/[\u0000-\u001f/\\:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80) || 'Rechnung';

const stamm = r => dateiname(`${r.datum ?? 'ohne Datum'} ${r.name}`);
async function belegDateien(r) {
  const dateien = [];
  for (const [i, n] of (r.belege ?? []).entries()) {
    const puffer = await holen(n).catch(() => null);
    if (!puffer) continue;
    const endung = n.split('.').pop(), seite = r.belege.length > 1 ? ` Seite ${i + 1}` : '';
    dateien.push(new File([puffer], `${stamm(r)}${seite}.${endung}`, { type: endung === 'pdf' ? 'application/pdf' : 'image/jpeg' }));
  }
  return dateien;
}

async function ausgeben(dateien) {
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: dateien })) {
    try { await navigator.share({ files: dateien }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  for (const d of dateien) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(d); a.download = d.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    await new Promise(r => setTimeout(r, 300));
  }
  return true;
}
const excelDatei = () => new File([excelVon(holeAlle())], 'Rechnungen.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

async function vonHandAblegen(r, knopf) {
  // Dateien vorher fertig laden: das Teilen-Menü muss direkt auf den Tipp folgen
  knopf.disabled = true;
  try {
    const auto = automatisch(), belege = await belegDateien(r);
    if (auto && !belege.length) { zeige($('hinweis'), 'Der Beleg ist auf diesem Gerät nicht mehr vorhanden. Du findest ihn an deinem Ablageort im Ordner „Belege“.'); $('formDialog').close(); return true; }
    const dateien = auto ? belege : [excelDatei(), ...belege];
    if (!belege.length) zeige($('hinweis'), 'Der Beleg ist auf diesem Gerät nicht mehr vorhanden, es wird nur die Tabelle abgelegt.');
    return await ausgeben(dateien);
  } finally { knopf.disabled = false; }
}
$('abgleich').onclick = () => sichern(true);
$('excel').onclick = () => ausgeben([excelDatei()]);
$('ablageKnopf').onclick = async () => { if (!letzte || await vonHandAblegen(letzte, $('ablageKnopf'))) $('ablage').hidden = true; };
$('ablageZu').onclick = () => { $('ablage').hidden = true; };
$('teilen').onclick = () => vonHandAblegen(aktuell, $('teilen'));

/* ---------- Automatische Ablage: Ordner oder GitHub ---------- */
let laeuft = null, nochmal = false;
function uebernehmen(alle) {
  // Änderungen während des Schreibens nicht überschreiben
  localStorage.setItem(DATEN, JSON.stringify(zusammenfuehren(holeAlle(), alle)));
  zeichnen();
}
async function githubAbgleich(cfg) {
  uebernehmen(await abgleichen(cfg, holeAlle, excelVon, laden(EXCEL_STAND) !== excelForm()));
  localStorage.setItem(EXCEL_STAND, JSON.stringify(excelForm()));
}
async function belegeSichern(cfg) {
  const gebraucht = new Set(aktive().flatMap(r => r.belege ?? [])), oben = new Set(laden(HOCHGELADEN, []));
  for (const n of await wartende()) {
    if (speichert) return; // Belege eines gerade laufenden Speichervorgangs nicht anfassen
    if (!gebraucht.has(n)) { await entfernen(n); continue; }
    if (oben.has(n)) continue;
    await belegHochladen(cfg, n, await holen(n));
    oben.add(n); localStorage.setItem(HOCHGELADEN, JSON.stringify([...oben]));
  }
}
async function ordnerAbgleich(ziel) {
  uebernehmen(await ordner.abgleichen(ziel, holeAlle, excelVon, excelForm(), n => holen(n).catch(() => null), stamm));
}
async function abgleichStarten(fragen) {
  if (einstellungen().ort === 'github') { const cfg = laden(GITHUB); await githubAbgleich(cfg); return belegeSichern(cfg); }
  const ziel = await ordner.gewaehlt();
  if (!ziel) throw new Error('Es ist kein Ordner gewählt. Bitte in den Einstellungen nachholen.');
  if (!await ordner.erlaubt(ziel, fragen)) throw new Error(`Der Browser braucht wieder deine Erlaubnis für den Ordner „${ziel.name}“. Bitte auf „Synchronisieren“ tippen.`);
  await ordnerAbgleich(ziel);
}
function stand(text, laeuftGerade = false) {
  zeige($('stand'), text);
  $('abgleich').disabled = laeuftGerade;
}
function sichern(fragen = false) {
  if (!automatisch()) {
    stand('');
    return zeige($('hinweis'), aktive().length ? 'Die Daten liegen nur auf diesem Gerät. Lege die Tabelle regelmäßig ab und speichere ab und zu eine Sicherung (Einstellungen).' : '');
  }
  if (laeuft) { nochmal = true; return; }
  stand('Wird synchronisiert …', true);
  laeuft = abgleichStarten(fragen === true).then(() => { zeige($('hinweis')); stand(`Synchronisiert um ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`); },
    e => { console.error(e); stand('Noch nicht synchronisiert'); zeige($('hinweis'), `Nicht abgelegt: ${e.message}`); })
    .finally(() => { laeuft = null; if (nochmal) { nochmal = false; sichern(); } });
}

/* ---------- Einstellungen ---------- */
let neuerOrdner = null;
const ortGewaehlt = () => document.querySelector('[name=ort]:checked').value;
function ortZeigen() {
  $('ordnerTeil').hidden = ortGewaehlt() !== 'ordner'; $('githubTeil').hidden = ortGewaehlt() !== 'github';
  $('ordnerName').textContent = neuerOrdner ? `Gewählt: ${neuerOrdner.name}` : 'Noch kein Ordner gewählt.';
}
async function einstellungenOeffnen() {
  const e = einstellungen(), cfg = laden(GITHUB), neu = !eingerichtet();
  neuerOrdner = ordner.moeglich ? await ordner.gewaehlt().catch(() => null) ?? null : null;
  $('einTitel').textContent = neu ? 'Willkommen' : 'Einstellungen';
  $('willkommen').hidden = !neu;
  const iphone = /iPhone|iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  $('homeHinweis').hidden = !iphone || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  $('personenNamen').value = e.personen.join(', ');
  $('kasseName').value = e.kasse; $('zweiteHaken').checked = !!e.beihilfe; $('zweiteName').value = e.beihilfe || 'Beihilfe'; $('zweiteFeld').hidden = !e.beihilfe;
  $('ortOrdner').disabled = !ordner.moeglich; $('ordnerFehlt').hidden = ordner.moeglich;
  document.querySelector(`[name=ort][value=${e.ort}]`).checked = true;
  $('repo').value = cfg?.repo ?? ''; $('token').value = cfg?.token ?? '';
  $('einZu').hidden = $('sicherungTeil').hidden = neu;
  zeige($('einHinweis')); ortZeigen();
  $('einDialog').showModal();
}
$('einstellungen').onclick = einstellungenOeffnen;
$('zweiteHaken').onchange = () => { $('zweiteFeld').hidden = !$('zweiteHaken').checked; };
document.querySelectorAll('[name=ort]').forEach(x => x.onchange = ortZeigen);
$('ordnerWahl').onclick = async () => {
  try { neuerOrdner = await ordner.waehlen(); zeige($('einHinweis')); ortZeigen(); }
  catch (e) { if (e.name !== 'AbortError') zeige($('einHinweis'), 'Dieser Ordner lässt sich nicht verwenden. Bitte einen anderen wählen, zum Beispiel einen neuen Unterordner in „Dokumente“.'); }
};
$('einDialog').oncancel = ev => { if (!eingerichtet()) ev.preventDefault(); };
$('einForm').onsubmit = async ev => {
  ev.preventDefault();
  const e = { kasse: $('kasseName').value.trim() || 'Krankenversicherung', beihilfe: $('zweiteHaken').checked ? $('zweiteName').value.trim() || 'Beihilfe' : '', personen: namenLesen($('personenNamen').value), ort: ortGewaehlt() };
  const knopf = $('einSpeichern');
  knopf.disabled = true;
  try {
    if (e.ort === 'ordner') {
      if (!neuerOrdner) return zeige($('einHinweis'), 'Bitte zuerst einen Ordner wählen.');
      if (!await ordner.erlaubt(neuerOrdner, true)) return zeige($('einHinweis'), 'Ohne Erlaubnis kann die App nicht in den Ordner schreiben.');
      await ordner.uebernehmen(neuerOrdner);
    }
    if (e.ort === 'github') {
      const cfg = { repo: $('repo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), token: $('token').value.trim() };
      if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo) || !/^[\x21-\x7e]+$/.test(cfg.token)) return zeige($('einHinweis'), 'Bitte das Repository als benutzername/name und den Schlüssel eintragen.');
      zeige($('einHinweis'), 'Verbindung wird geprüft …');
      if (laden(GITHUB)?.repo !== cfg.repo) for (const k of [HOCHGELADEN, EXCEL_STAND]) localStorage.removeItem(k);
      await githubAbgleich(cfg);
      localStorage.setItem(GITHUB, JSON.stringify(cfg));
    } else localStorage.removeItem(GITHUB);
    einstellungenSpeichern(e);
    $('ablage').hidden = true; $('einDialog').close(); zeichnen(); sichern();
  } catch (x) { console.error(x); zeige($('einHinweis'), x.message); }
  finally { knopf.disabled = false; }
};
$('sicherung').onclick = () => ausgeben([new File([JSON.stringify(holeAlle(), null, 1)], `Rechnungen-Sicherung ${heute()}.json`, { type: 'application/json' })]);
$('einlesen').onchange = async ev => {
  const datei = ev.target.files[0]; ev.target.value = '';
  if (!datei) return;
  try {
    const neu = JSON.parse(await datei.text());
    if (!Array.isArray(neu) || !neu.every(r => r && typeof r.id === 'string' && typeof r.geaendert === 'string' && (r.geloescht || typeof r.name === 'string'))) throw 0;
    uebernehmen(neu); sichern();
    zeige($('einHinweis'), `Sicherung eingelesen. Es sind jetzt ${aktive().length} Rechnungen vorhanden.`);
  } catch { zeige($('einHinweis'), 'Das ist keine Sicherung dieser App.'); }
};
if (!eingerichtet()) einstellungenOeffnen();

navigator.storage?.persist?.();
zeichnen(); sichern();
addEventListener('online', () => sichern());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sichern(); });

/* Neue Versionen selbst erkennen, auch wenn der Webspeicher Dateien lange zwischenspeichert. */
fetch('version.txt', { cache: 'no-store' }).then(r => r.ok ? r.text() : '').then(async t => {
  if (Number(t) > VERSION && sessionStorage.getItem('version') !== t) {
    sessionStorage.setItem('version', t);
    await fetch(location.href, { cache: 'reload' });
    if (!document.querySelector('dialog[open]')) location.reload();
  }
}).catch(() => {});
