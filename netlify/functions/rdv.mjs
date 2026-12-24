import { getStore } from '@netlify/blobs';
import dispo from '../dispo.mjs';

// av / ap = minutes bloquées avant et après (déplacement, installation)
// rabais : massages 25 % (Build et Peak), tests de lactate 10 % (Peak)
const SERVICES = {
  'rencontre-video': { fr: 'Rencontre de coaching (vidéo)', en: 'Coaching meeting (video)', durees: { 30: null }, av: 0, ap: 0 },
  'rencontre-tel': { fr: 'Rencontre de coaching (téléphone)', en: 'Coaching meeting (phone)', durees: { 30: null }, av: 0, ap: 0 },
  'rencontre-personne': { fr: 'Rencontre de coaching (en personne)', en: 'Coaching meeting (in person)', durees: { 30: null }, av: 30, ap: 30 },
  'massage-domicile': { fr: 'Massage à domicile', en: 'Massage at your home', durees: { 60: 70, 90: 105 }, rabais: 0.25, av: 30, ap: 30 },
  'massage-local': { fr: 'Massage au local (Lachine)', en: 'Massage at my location (Lachine)', durees: { 60: 70, 90: 105 }, rabais: 0.25, av: 0, ap: 30 },
  'lactate-lachine': { fr: 'Test de lactate (Lachine)', en: 'Lactate test (Lachine)', durees: { 60: 125 }, rabais: 0.1, av: 0, ap: 30 },
  'lactate-domicile': { fr: 'Test de lactate chez le client', en: 'Lactate test at your place', durees: { 60: 175 }, rabais: 0.1, av: 30, ap: 30 },
};
const chezClient = s => s.endsWith('-domicile'), aLachine = s => s === 'massage-local' || s === 'lactate-lachine';
const PAS = 30, ZONE = 'America/Toronto';
const min = t => +t.slice(0, 2) * 60 + +t.slice(3);
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const json = (o, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const local = ms => { const p = Object.fromEntries(fmt.formatToParts(ms).map(x => [x.type, x.value])); return { d: `${p.year}-${p.month}-${p.day}`, t: `${p.hour}:${p.minute}` }; };
// Heure de Montréal vers instant UTC (heure d'été comprise)
function instant(d, t) {
  const voulu = Date.parse(`${d}T${t}:00Z`);
  let ms = voulu;
  for (let i = 0; i < 2; i++) { const l = local(ms); ms += voulu - Date.parse(`${l.d}T${l.t}:00Z`); }
  return ms;
}
const plusJours = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const cases = (s, m, t) => { const r = []; for (let x = min(t) - s.av; x < min(t) + m + s.ap; x += PAS) r.push(hm(x)); return r; };

function heures(d, s, m, pris, maintenant) {
  if (dispo.ferme.includes(d)) return [];
  const jour = new Date(d + 'T12:00:00Z').getUTCDay(), bloque = dispo.bloque[d] || [], out = [];
  for (const [a, b] of dispo.semaine[jour] || []) for (let x = min(a); x + m <= min(b); x += PAS) {
    const t = hm(x);
    if (instant(d, t) - maintenant < dispo.preavisHeures * 36e5) continue;
    if (bloque.some(([i, j]) => x - s.av < min(j) && x + m + s.ap > min(i))) continue;
    if (cases(s, m, t).some(c => pris.has(`c/${d}/${c}`))) continue;
    out.push(t);
  }
  return out;
}
const ics = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
const utc = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');

// Avertit le script Google : il relit le rendez-vous ici, puis l'ajoute ou le retire de l'agenda.
const avertir = (context, r) => { if (dispo.agenda && context.waitUntil) context.waitUntil(fetch(dispo.agenda, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ d: r.d, id: r.id, k: r.k }) }).then(x => { if (!x.ok) console.error('agenda', x.status); }).catch(e => console.error('agenda', e))); };

export default async (req, context) => {
  const store = getStore({ name: context.deploy?.context === 'production' ? 'rdv' : 'rdv-test', consistency: 'strong' });
  const url = new URL(req.url), q = url.searchParams, maintenant = Date.now();
  const trouver = async (d, id, k) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || !/^[0-9a-f-]{36}$/.test(id) || !k) return null;
    const r = await store.get(`b/${d}/${id}`, { type: 'json' });
    return r && r.k === k ? r : null;
  };
  const clesPrises = async () => new Set((await store.list({ prefix: 'c/' })).blobs.map(b => b.key));

  if (req.method === 'GET') {
    if (q.get('id')) {
      const r = await trouver(q.get('d'), q.get('id'), q.get('k'));
      if (!r) return json({ erreur: 'introuvable' }, 404);
      const debut = instant(r.d, r.t), s = SERVICES[r.s];
      if (q.has('ics')) {
        const lien = `${url.origin}/rendez-vous?d=${r.d}&id=${r.id}&k=${r.k}`;
        const notes = [r.nom, r.tel, r.courriel, r.prix ? r.prix.toFixed(2) + ' $' : '', r.note, (r.lang === 'en' ? 'Cancel: ' : 'Annuler : ') + lien].filter(Boolean).join('\n');
        const corps = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Canal Endurance//RDV//FR', 'BEGIN:VEVENT', `UID:${r.id}@canalendurance.com`, `DTSTAMP:${utc(maintenant)}`, `DTSTART:${utc(debut)}`, `DTEND:${utc(debut + r.m * 6e4)}`,
          `SUMMARY:${ics('Canal Endurance – ' + s[r.lang])}`, `LOCATION:${ics(r.adresse || '')}`, `DESCRIPTION:${ics(notes)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT4H', 'DESCRIPTION:Canal Endurance', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
        return new Response(corps.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="canal-endurance.ics"', 'Cache-Control': 'no-store' } });
      }
      // Lu par le script Google Agenda (mêmes renseignements que le fichier .ics)
      if (q.has('agenda')) return json({ titre: `${s.fr} – ${r.nom}`, debut, fin: debut + r.m * 6e4, lieu: r.adresse || '', notes: [r.tel, r.courriel, r.prix ? r.prix.toFixed(2) + ' $' + (r.rabais ? ` (rabais ${r.s.startsWith('lactate') ? 'Peak' : 'Build/Peak'} : à vérifier)` : '') : '', r.note, `${url.origin}/rendez-vous?d=${r.d}&id=${r.id}&k=${r.k}`].filter(Boolean).join('\n') });
      return json({ s: r.s, m: r.m, d: r.d, t: r.t, prix: r.prix, annulable: debut - maintenant >= dispo.annulationHeures * 36e5 });
    }
    const s = SERVICES[q.get('s')], m = +q.get('m');
    if (!s || !(m in s.durees)) return json({ erreur: 'service' }, 400);
    const pris = await clesPrises(), jours = [], auj = local(maintenant).d;
    // Ménage : efface les rendez-vous de plus de 90 jours
    const limite = plusJours(auj, -90);
    for (const { key } of (await store.list({ prefix: 'b/' })).blobs) if (key.slice(2, 12) < limite) await store.delete(key);
    for (const key of pris) if (key.slice(2, 12) < limite) await store.delete(key);
    for (let i = 0; i <= dispo.joursAffiches; i++) { const d = plusJours(auj, i), h = heures(d, s, m, pris, maintenant); if (h.length) jours.push({ d, h }); }
    return json({ jours });
  }

  if (req.method !== 'POST') return json({ erreur: 'methode' }, 405);
  let b; try { b = await req.json(); } catch { return json({ erreur: 'donnees' }, 400); }
  if (!b || typeof b !== 'object') return json({ erreur: 'donnees' }, 400);

  if (b.action === 'annuler') {
    const r = await trouver(String(b.d), String(b.id), b.k);
    if (!r) return json({ erreur: 'introuvable' }, 404);
    if (instant(r.d, r.t) - maintenant < dispo.annulationHeures * 36e5) return json({ erreur: 'tard' }, 409);
    await store.delete(`b/${r.d}/${r.id}`);
    for (const c of cases(SERVICES[r.s], r.m, r.t)) await store.delete(`c/${r.d}/${c}`);
    avertir(context, r);
    return json({ ok: true, nom: r.nom, courriel: r.courriel, tel: r.tel, service: SERVICES[r.s].fr });
  }

  const txt = (v, n) => String(v ?? '').trim().slice(0, n);
  const s = SERVICES[b.s], m = +b.m, d = String(b.d), t = String(b.t);
  const nom = txt(b.nom, 80), courriel = txt(b.courriel, 120).toLowerCase(), tel = txt(b.tel, 30), rue = txt(b.adresse, 200), secteur = txt(b.secteur, 40), adresse = s && chezClient(b.s) && rue ? `${rue}, ${secteur}` : aLachine(b.s) ? 'Lachine, Montréal' : '', note = txt(b.note, 500);
  if (b.site || !s || !(m in s.durees) || !/^\d{4}-\d\d-\d\d$/.test(d) || !/^\d\d:\d\d$/.test(t)) return json({ erreur: 'donnees' }, 400);
  if (!nom || !/^\S+@\S+\.\S+$/.test(courriel) || tel.replace(/\D/g, '').length < 10 || (chezClient(b.s) && !(rue && dispo.secteurs.includes(secteur)))) return json({ erreur: 'champs' }, 400);
  const auj = local(maintenant).d;
  if (d < auj || d > plusJours(auj, dispo.joursAffiches) || !heures(d, s, m, await clesPrises(), maintenant).includes(t)) return json({ erreur: 'pris' }, 409);

  // Limite par personne
  let actifs = 0;
  for (const { key } of (await store.list({ prefix: 'b/' })).blobs) {
    const jour = key.slice(2, 12);
    if (jour >= auj && (await store.get(key, { type: 'json' }))?.courriel === courriel) actifs++;
  }
  if (actifs >= dispo.maxParPersonne) return json({ erreur: 'max' }, 429);

  // Réserve chaque case de 30 min : onlyIfNew empêche deux personnes de prendre la même heure.
  const id = crypto.randomUUID(), k = crypto.randomUUID(), eues = [];
  const relacher = () => Promise.all(eues.map(c => store.delete(c)));
  try {
    for (const c of cases(s, m, t)) {
      const { modified } = await store.set(`c/${d}/${c}`, id, { onlyIfNew: true });
      if (!modified) { await relacher(); return json({ erreur: 'pris' }, 409); }
      eues.push(`c/${d}/${c}`);
    }
    const plein = s.durees[m], rabais = !!(plein && b.rabais && s.rabais), prix = plein ? Math.round(plein * (rabais ? 1 - s.rabais : 1) * 100) / 100 : null;
    await store.setJSON(`b/${d}/${id}`, { id, k, s: b.s, m, d, t, nom, courriel, tel, adresse, note, rabais, prix, lang: b.lang === 'en' ? 'en' : 'fr' });
    avertir(context, { d, id, k });
    return json({ ok: true, id, k, prix, service: s.fr });
  } catch (e) { await relacher(); console.error(e); return json({ erreur: 'serveur' }, 500); }
};

export const config = { path: '/api/rdv', rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 40 } };
