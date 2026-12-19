/** Données réelles : lieux de soins et cabinets médicaux de Tunisie issus d'OpenStreetMap
 *  (© contributeurs OpenStreetMap, licence ODbL — https://www.openstreetmap.org/copyright).
 *
 *    npm run db:import-osm                     importe l'instantané db/seed-data/osm-tunisia.json
 *    npm run db:import-osm -- --refresh        télécharge d'abord une version à jour depuis Overpass, puis importe
 *    npm run db:import-osm -- --from f.json    reconstruit l'instantané à partir d'une réponse Overpass enregistrée
 *
 *  Pourquoi un instantané ? Les serveurs Overpass publics sont souvent saturés : interroger OSM à chaque visite
 *  rendait la carte lente ou vide. L'instantané rend l'import reproductible ; --refresh le met à jour.
 *
 *  Idempotent : chaque fiche a pour clé son identifiant OSM (seed_key « osm-node-123 »). Relancer met à jour les
 *  fiches, ajoute les nouvelles et retire celles qui ont disparu d'OSM. Les cabinets importés sont des fiches
 *  publiques « non revendiquées » (sans compte ni agenda) : ils ne sont pas réservables en ligne. */
const fs = require('fs');
const path = require('path');
const { inTunisia, nearestCity } = require('../lib/tunisia-geo');

const SNAPSHOT = path.join(__dirname, 'seed-data', 'osm-tunisia.json');
const OVERPASS = (process.env.OVERPASS_URLS
  || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter')
  .split(',').map((s) => s.trim()).filter(Boolean);
const QUERY = `[out:json][timeout:180];
area["ISO3166-1"="TN"][admin_level=2]->.tn;
(
  nwr["amenity"~"^(pharmacy|hospital|clinic|doctors|dentist)$"](area.tn);
  nwr["healthcare"~"^(pharmacy|hospital|clinic|centre|laboratory|radiology|imaging|doctor|dentist|physiotherapist)$"](area.tn);
);
out center tags;`;

/* ------------------------------------------------------------ classement */

const ARABIC = /[؀-ۿ]/;
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Valeurs de la balise healthcare:speciality → libellé de la table specialties. */
const SPECIALITY_TAG = {
  general: 'Médecin généraliste', family_medicine: 'Médecin généraliste', paediatrics: 'Pédiatre', pediatrics: 'Pédiatre',
  gynaecology: 'Gynécologue', obstetrics: 'Gynécologue', cardiology: 'Cardiologue', dermatology: 'Dermatologue',
  dermatovenereology: 'Dermatologue', ophthalmology: 'Ophtalmologue', otorhinolaryngology: 'ORL', orthopaedics: 'Orthopédiste',
  traumatology: 'Orthopédiste', rheumatology: 'Rhumatologue', neurology: 'Neurologue', psychiatry: 'Psychiatre',
  child_psychiatry: 'Psychiatre', psychology: 'Psychologue', endocrinology: 'Endocrinologue', diabetology: 'Endocrinologue',
  gastroenterology: 'Gastro-entérologue', pulmonology: 'Pneumologue', pneumology: 'Pneumologue', urology: 'Urologue',
  nephrology: 'Néphrologue', allergology: 'Allergologue', nutrition: 'Nutritionniste', dietetics: 'Nutritionniste',
  physiotherapy: 'Kinésithérapeute', dentist: 'Dentiste', dentistry: 'Dentiste',
};

/** Mots du nom (français sans accents / arabe) → spécialité. L'ordre compte : le plus précis d'abord. */
const SPECIALITY_WORDS = [
  [/dent(aire|iste)|orthodont|stomato/, /أسنان|الاسنان/, 'Dentiste'],
  [/kine|physioth|reeducation/, /العلاج الطبيعي|ترويض/, 'Kinésithérapeute'],
  [/psychiatr/, /نفساني|الأمراض النفسية|الطب النفسي/, 'Psychiatre'],
  [/psycholog/, /علم النفس|أخصائي نفسي/, 'Psychologue'],
  [/gyn[ea]?co|obstetri/, /نساء|توليد|النسائي/, 'Gynécologue'],
  [/p[ae]?diatr/, /أطفال|الاطفال/, 'Pédiatre'],
  [/cardio/, /القلب|قلب/, 'Cardiologue'],
  [/dermato/, /الجلد|جلدية/, 'Dermatologue'],
  [/oph?talm|ophthalm/, /العيون|عيون/, 'Ophtalmologue'],
  [/\borl\b|otorhino|oto rhino/, /أنف|حنجرة/, 'ORL'],
  [/orthop|traumato/, /العظام|عظام/, 'Orthopédiste'],
  [/rhumato/, /روماتيزم|المفاصل/, 'Rhumatologue'],
  [/neurolog/, /الأعصاب|الاعصاب|أعصاب/, 'Neurologue'],
  [/endocrin|diabet/, /السكري|الغدد/, 'Endocrinologue'],
  [/gastro|hepato/, /الجهاز الهضمي|الهضم/, 'Gastro-entérologue'],
  [/pneumo/, /الأمراض الصدرية|الرئة/, 'Pneumologue'],
  [/urolog/, /المسالك/, 'Urologue'],
  [/nephro/, /الكلى/, 'Néphrologue'],
  [/allergo/, /الحساسية/, 'Allergologue'],
  [/nutrition|dieteti/, /التغذية/, 'Nutritionniste'],
  [/generaliste|medecine generale|medecin de famille/, /طب عام|الطب العام/, 'Médecin généraliste'],
];

const names = (t) => ({
  latin: fold([t.name, t['name:fr'], t['name:en']].filter(Boolean).join(' ')),
  arabic: [t.name, t['name:ar']].filter(Boolean).join(' '),
});

/** Type de fiche : pharmacy | hospital | clinic | laboratory | radiology | health_center | doctor, ou null (ignorée). */
function kindOf(t) {
  const { amenity: a, healthcare: h } = t;
  const { latin, arabic } = names(t);
  if (a === 'veterinary' || h === 'veterinary' || /prothesiste/.test(latin)) return null;
  if (a === 'pharmacy' || h === 'pharmacy') return 'pharmacy';
  // Le nom l'emporte sur la balise, souvent approximative (« Centre IRM » balisé laboratoire)
  const imaging = /radiolog|imagerie|scanner|\birm\b/.test(latin) || /الأشعة|الاشعة|أشعة/.test(arabic);
  if (imaging || h === 'radiology' || h === 'imaging') return 'radiology';
  if (/dialyse/.test(latin) || /تصفية الدم/.test(arabic)) return 'clinic';
  if (h === 'laboratory' || /laborato|analyses (medicales|biologiques)|biologie medicale/.test(latin) || /مخبر|تحاليل/.test(arabic)) return 'laboratory';
  if (a === 'hospital' || h === 'hospital') return 'hospital';
  if (h === 'centre' || /centre de sante|\bcsb\b|dispensaire/.test(latin) || /مركز الصحة|المركز الصحي|مستوصف/.test(arabic)) return 'health_center';
  if (a === 'clinic' || h === 'clinic') return 'clinic';
  const practice = ['doctors', 'dentist', 'dentiste'].includes(a) || ['doctor', 'dentist', 'physiotherapist'].includes(h);
  if (!practice) return null;
  // Un « centre médical » ou une polyclinique sans nom de praticien est un lieu de soins, pas un cabinet
  const person = /\b(dr|docteur|doctor)\b/.test(latin) || /الدكتور|دكتور/.test(arabic);
  if (!person && (/clinique|centre medical|cabinet de groupe/.test(latin) || /المركز الطبي|مركز طبي|مصحة/.test(arabic))) return 'clinic';
  return 'doctor';
}

/** Spécialité d'un cabinet. null si la balise indique une spécialité absente de l'annuaire (la fiche est alors ignorée). */
function specialtyOf(t) {
  if (t.amenity === 'dentist' || t.amenity === 'dentiste' || t.healthcare === 'dentist') return 'Dentiste';
  if (t.healthcare === 'physiotherapist') return 'Kinésithérapeute';
  for (const v of String(t['healthcare:speciality'] ?? '').split(';').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    if (SPECIALITY_TAG[v]) return SPECIALITY_TAG[v];
  }
  const { latin, arabic } = names(t);
  for (const [fr, ar, label] of SPECIALITY_WORDS) if (fr.test(latin) || ar.test(arabic)) return label;
  return t['healthcare:speciality'] ? null : 'Médecin généraliste';
}

/** « Mo-Fr 08:00-12:00,14:00-18:00; Sa 08:00-13:00 » → « Lun–Ven 08:00–12:00, 14:00–18:00 · Sam 08:00–13:00 ». */
const DAYS = { Mo: 'Lun', Tu: 'Mar', We: 'Mer', Th: 'Jeu', Fr: 'Ven', Sa: 'Sam', Su: 'Dim', PH: 'Fériés' };
function humanHours(oh) {
  if (!oh) return null;
  if (oh.trim() === '24/7') return 'Ouvert 24 h/24, 7 j/7';
  return oh.split(';').map((p) => p.trim()).filter(Boolean).map((p) => p
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (d) => DAYS[d])
    .replace(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/g, '$1–$2')
    .replace(/(\p{L})-(\p{L})/gu, '$1–$2')
    .replace(/\boff\b/gi, 'fermé')
    .replace(/,(?=\S)/g, ', ')).join(' · ').slice(0, 300);
}

const first = (t, ...keys) => {
  for (const k of keys) if (t[k]) return String(t[k]).split(';')[0].trim();
  return null;
};
const clean = (s) => (s ? String(s).replace(/\s+/g, ' ').trim().slice(0, 150) : null);

/** Élément Overpass → fiche compacte de l'instantané (ou null). */
function toRecord(el) {
  const t = el.tags ?? {};
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (lat == null || lng == null || !inTunisia(lat, lng)) return null;
  const kind = kindOf(t);
  if (!kind) return null;
  const nameAr = clean(t['name:ar'] || (ARABIC.test(t.name ?? '') ? t.name : null));
  const name = clean(t['name:fr'] || (t.name && !ARABIC.test(t.name) ? t.name : null) || nameAr);
  const specialty = kind === 'doctor' ? specialtyOf(t) : null;
  if (kind === 'doctor' && (!name || !specialty)) return null;
  const { latin, arabic } = names(t);
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const website = first(t, 'website', 'contact:website', 'url');
  return {
    osm: `${el.type}/${el.id}`, kind, specialty, name, name_ar: nameAr,
    lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6,
    address: clean([street, t['addr:city'] || t['addr:suburb'] || t['addr:place']].filter(Boolean).join(', ')) || null,
    phone: first(t, 'phone', 'contact:phone', 'contact:mobile', 'mobile')?.slice(0, 30) ?? null,
    website: /^https?:\/\/\S+$/.test(website ?? '') ? website.slice(0, 300) : null,
    // Ouvert 24 h/24, ou pharmacie de nuit (nombreuses en Tunisie : « Pharmacie de nuit », horaires du soir au matin)
    open_24h: /^\s*24\/7\s*$/.test(t.opening_hours ?? '') || (kind === 'pharmacy' && (/\bnuit\b/.test(latin) || /الليل|ليلية/.test(arabic)
      || /\b(1[89]|2[0-3]):\d{2}\s*-\s*0?[0-8]:\d{2}|00:00\s*-\s*24:00/.test(t.opening_hours ?? ''))),
    hours: humanHours(t.opening_hours),
    emergency: t.emergency === 'yes' || (kind === 'hospital' && (/urgence/.test(latin) || /استعجالي|طوارئ/.test(arabic))),
    is_public: ['public', 'government'].includes(t['operator:type'])
      || /\bchu\b|hopital (regional|universitaire|local|de circonscription)|\bcsb\b|dispensaire/.test(latin)
      || /المستشفى الجامعي|مستشفى جامعي|الجهوي|المحلي|مركز الصحة الأساسية/.test(arabic)
      || /ministere|ministry|وزارة/.test(fold(t.operator)),
  };
}

/** Réponse Overpass → instantané (dédoublonné, trié pour des différences lisibles). */
function buildSnapshot(raw) {
  const seen = new Set();
  const items = (raw.elements ?? []).map(toRecord).filter((r) => r && !seen.has(r.osm) && seen.add(r.osm))
    .sort((a, b) => a.kind.localeCompare(b.kind) || (a.name ?? '').localeCompare(b.name ?? '') || a.osm.localeCompare(b.osm));
  return {
    source: 'OpenStreetMap (Overpass API)',
    license: 'ODbL 1.0 — © contributeurs OpenStreetMap — https://www.openstreetmap.org/copyright',
    osm_base: raw.osm3s?.timestamp_osm_base ?? null,
    count: items.length,
    items,
  };
}

async function fetchOverpass() {
  for (let attempt = 1; attempt <= 4; attempt++) {
    for (const url of OVERPASS) {
      const host = new URL(url).hostname;
      try {
        const res = await fetch(url, {
          method: 'POST', body: 'data=' + encodeURIComponent(QUERY), signal: AbortSignal.timeout(200_000),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': 'SehhaTN/2.0 (annuaire de sante)', Accept: 'application/json' },
        });
        const text = await res.text();
        // Certaines instances répondent 200 avec une page d'erreur HTML : on exige du JSON avec des éléments.
        if (res.ok && text.trimStart().startsWith('{')) {
          const data = JSON.parse(text);
          if (data.elements?.length) { console.log(`  ✓ ${data.elements.length} éléments reçus de ${host}`); return data; }
        }
        console.warn(`  ${host} : réponse inutilisable (HTTP ${res.status})`);
      } catch (err) {
        console.warn(`  ${host} : ${err.message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 5000 * attempt));
  }
  throw new Error('Overpass indisponible : l’instantané existant est conservé');
}

/* ------------------------------------------------------------ import */

const DEFAULT_NAMES = {
  pharmacy: ['Pharmacie', 'صيدلية'], hospital: ['Hôpital', 'مستشفى'], clinic: ['Clinique', 'مصحة'],
  laboratory: ['Laboratoire d’analyses', 'مخبر تحاليل'], radiology: ['Centre de radiologie', 'مركز أشعة'],
  health_center: ['Centre de santé', 'مركز صحي'],
};
const seedKey = (r) => `osm-${r.osm.replace('/', '-')}`;
const osmUrl = (r) => `https://www.openstreetmap.org/${r.osm}`;

function loadSnapshot() { return JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8')); }

/** Une fiche par ligne, sans champ vide : fichier compact et différences lisibles dans git. */
function writeSnapshot({ items, ...meta }) {
  const head = JSON.stringify(meta, null, 2).slice(0, -2);
  const lines = items.map((i) => '    ' + JSON.stringify(i, (k, v) => (v === null ? undefined : v)));
  fs.writeFileSync(SNAPSHOT, `${head},\n  "items": [\n${lines.join(',\n')}\n  ]\n}\n`);
}

/** Importe l'instantané dans la base (dans la transaction `db`). Les anciens lieux fictifs sont retirés. */
async function importOsm(db, snapshot = loadSnapshot()) {
  const where = (r) => { const c = nearestCity(r.lat, r.lng); return { city: c.name, city_ar: c.ar, governorate: c.governorate }; };

  const facilities = snapshot.items.filter((r) => r.kind !== 'doctor').map((r) => {
    const p = where(r);
    const [fr, ar] = DEFAULT_NAMES[r.kind];
    return {
      seed_key: seedKey(r), osm_url: osmUrl(r), type: r.kind,
      name: r.name ?? `${fr} (${p.city})`, name_ar: r.name_ar ?? (r.name ? null : `${ar} (${p.city_ar})`),
      open_24h: !!r.open_24h, has_emergency: !!r.emergency, is_public: !!r.is_public,
      governorate: p.governorate, city: p.city, address: r.address, phone: r.phone, website: r.website,
      latitude: r.lat, longitude: r.lng, opening_hours: r.hours,
    };
  });
  await db.query(
    `INSERT INTO facilities (seed_key, osm_url, source, type, name, name_ar, governorate, city, address, phone, website,
                             latitude, longitude, open_24h, has_emergency, opening_hours, is_public, is_demo)
     SELECT seed_key, osm_url, 'osm', type, name, name_ar, governorate, city, address, phone, website,
            latitude, longitude, open_24h, has_emergency, opening_hours, is_public, FALSE
       FROM json_populate_recordset(NULL::facilities, $1)
     ON CONFLICT (seed_key) DO UPDATE SET osm_url = EXCLUDED.osm_url, source = 'osm', type = EXCLUDED.type, name = EXCLUDED.name,
       name_ar = EXCLUDED.name_ar, governorate = EXCLUDED.governorate, city = EXCLUDED.city, address = EXCLUDED.address,
       phone = EXCLUDED.phone, website = EXCLUDED.website, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
       open_24h = EXCLUDED.open_24h, has_emergency = EXCLUDED.has_emergency, opening_hours = EXCLUDED.opening_hours,
       is_public = EXCLUDED.is_public, is_demo = FALSE`,
    [JSON.stringify(facilities)]);
  const goneF = await db.query(`DELETE FROM facilities WHERE source = 'osm' AND NOT (seed_key = ANY($1))`, [facilities.map((f) => f.seed_key)]);
  const demoF = await db.query('DELETE FROM facilities WHERE is_demo');

  const doctors = snapshot.items.filter((r) => r.kind === 'doctor').map((r) => {
    const p = where(r);
    return {
      seed_key: seedKey(r), osm_url: osmUrl(r), name: r.name, specialty: r.specialty, governorate: p.governorate, city: p.city,
      address: r.address, phone: r.phone, schedule: r.hours, latitude: r.lat, longitude: r.lng,
    };
  });
  // Une fiche revendiquée par un médecin inscrit (user_id renseigné) n'est jamais écrasée par l'import.
  await db.query(
    `INSERT INTO doctors (seed_key, osm_url, source, name, title, specialty, governorate, city, address, phone, schedule,
                          latitude, longitude, location_precise, is_demo)
     SELECT seed_key, osm_url, 'osm', name, '', specialty, governorate, city, address, phone, schedule,
            latitude, longitude, TRUE, FALSE
       FROM json_populate_recordset(NULL::doctors, $1)
     ON CONFLICT (seed_key) DO UPDATE SET osm_url = EXCLUDED.osm_url, name = EXCLUDED.name, specialty = EXCLUDED.specialty,
       governorate = EXCLUDED.governorate, city = EXCLUDED.city, address = EXCLUDED.address, phone = EXCLUDED.phone,
       schedule = EXCLUDED.schedule, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, updated_at = NOW()
     WHERE doctors.user_id IS NULL`,
    [JSON.stringify(doctors)]);
  const goneD = await db.query(
    `DELETE FROM doctors WHERE source = 'osm' AND user_id IS NULL AND NOT (seed_key = ANY($1))`, [doctors.map((d) => d.seed_key)]);

  console.log(`✓ OpenStreetMap (${snapshot.osm_base?.slice(0, 10) ?? 'date inconnue'}) : ${facilities.length} lieux de soins, `
    + `${doctors.length} cabinets · retirés : ${goneF.rowCount + goneD.rowCount} fiches disparues d’OSM, ${demoF.rowCount} lieux fictifs`);
  return { facilities: facilities.length, doctors: doctors.length };
}

module.exports = { importOsm, buildSnapshot, toRecord, kindOf, specialtyOf, humanHours, SNAPSHOT };

/* ------------------------------------------------------------ ligne de commande */

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    let snapshot = null;
    if (args.includes('--refresh') || args.includes('--from')) {
      const from = args[args.indexOf('--from') + 1];
      const raw = args.includes('--from') ? JSON.parse(fs.readFileSync(from, 'utf8')) : await fetchOverpass();
      snapshot = buildSnapshot(raw);
      writeSnapshot(snapshot);
      console.log(`✓ instantané écrit : ${path.relative(process.cwd(), SNAPSHOT)} (${snapshot.count} fiches)`);
    }
    const pool = require('./index');
    await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    await pool.withTransaction((db) => importOsm(db, snapshot ?? loadSnapshot()));
    await pool.end();
  })().catch((err) => {
    console.error('Erreur :', err.message);
    process.exit(1);
  });
}
