/** Ordonnances et résultats d'examens.
 *  - Le patient voit tout son dossier, ajoute ses résultats (PDF, JPEG, PNG ≤ 5 Mo) et peut supprimer un document.
 *  - Un médecin ne peut écrire une ordonnance ou ajouter un document que pour un patient avec qui il a un rendez-vous.
 *    Il voit les documents qu'il a rédigés, et ceux du patient seulement si celui-ci partage sa carte santé.
 *  Les fichiers sont stockés dans PostgreSQL (colonne bytea) et vérifiés d'après leur contenu, pas seulement leur nom. */
const express = require('express');
const { z } = require('zod');
const pool = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { parse, idParam } = require('../lib/http');
const { sendInBackground } = require('../lib/mailer');
const emails = require('../lib/emails');

const router = express.Router();
router.use(express.json({ limit: '8mb' }));          // fichier encodé en base64 (5 Mo → ~6,7 Mo)
router.use(requireAuth, requireRole('patient', 'doctor'));

const MAX_BYTES = 5 * 1024 * 1024;
const SIGNATURES = {                                  // premiers octets de chaque format accepté
  'application/pdf': [0x25, 0x50, 0x44, 0x46],         // %PDF
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
};

const line = z.object({
  name: z.string().trim().min(1, 'Médicament : nom requis').max(120),
  dosage: z.string().trim().max(60).optional(),
  frequency: z.string().trim().max(80).optional(),
  duration: z.string().trim().max(60).optional(),
});
const prescriptionSchema = z.object({
  patient_id: z.number().int().positive(),
  items: z.array(line).min(1, 'Ajoutez au moins un médicament').max(15),
  notes: z.string().trim().max(2000).optional(),
});
const uploadSchema = z.object({
  patient_id: z.number().int().positive().optional(),              // obligatoire pour un médecin
  kind: z.enum(['lab_result', 'imaging', 'report', 'other'], { error: 'Type de document invalide' }),
  title: z.string().trim().min(2, 'Titre trop court').max(120),
  notes: z.string().trim().max(2000).optional(),
  file: z.object({
    name: z.string().trim().min(1).max(150),
    type: z.enum(Object.keys(SIGNATURES), { error: 'Format accepté : PDF, JPEG ou PNG' }),
    data: z.string().min(4).max(7_200_000),
  }),
});

const META = `m.id, m.patient_id, m.kind, m.title, m.notes, m.items, m.file_name, m.mime_type, m.size_bytes, m.created_at,
  m.doctor_id, d.name AS doctor_name, d.specialty AS doctor_specialty, d.address AS doctor_address, d.city AS doctor_city,
  d.phone AS doctor_phone, p.name AS patient_name`;
const FROM = 'FROM medical_documents m JOIN users p ON p.id = m.patient_id LEFT JOIN doctors d ON d.id = m.doctor_id';

/** Fiche du médecin connecté. */
async function myDoctorId(userId) {
  const { rows: [d] } = await pool.query('SELECT id FROM doctors WHERE user_id = $1', [userId]);
  return d?.id ?? null;
}
/** Le médecin suit-il ce patient (rendez-vous non annulé), et le patient partage-t-il sa carte ? */
async function relation(doctorId, patientId) {
  const { rows: [r] } = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM appointments WHERE doctor_id = $1 AND patient_id = $2 AND status <> 'cancelled') AS linked,
            COALESCE((SELECT share_with_doctors FROM health_cards WHERE user_id = $2), FALSE) AS shared`, [doctorId, patientId]);
  return r;
}
/** Droit de lecture d'un document. */
async function canRead(user, doc) {
  if (user.role === 'patient') return doc.patient_id === user.id;
  const me = await myDoctorId(user.id);
  if (!me) return false;
  if (doc.doctor_id === me) return true;
  const r = await relation(me, doc.patient_id);
  return r.linked && r.shared;
}
const view = ({ items, ...d }) => ({ ...d, items: items ?? null, has_file: !!d.mime_type });

// GET /api/documents/me : mon dossier (patient)
router.get('/me', requireRole('patient'), async (req, res) => {
  const { rows } = await pool.query(`SELECT ${META} ${FROM} WHERE m.patient_id = $1 ORDER BY m.created_at DESC`, [req.user.id]);
  res.set('Cache-Control', 'no-store');
  res.json(rows.map(view));
});

// GET /api/documents/patients/:patientId : documents d'un patient suivi (médecin)
router.get('/patients/:patientId', requireRole('doctor'), async (req, res) => {
  const patientId = idParam(req, res, 'patientId');
  if (!patientId) return;
  const me = await myDoctorId(req.user.id);
  const r = me && await relation(me, patientId);
  if (!r?.linked) return res.status(404).json({ error: 'Patient introuvable parmi vos rendez-vous' });
  const { rows } = await pool.query(
    `SELECT ${META} ${FROM} WHERE m.patient_id = $1 AND (m.doctor_id = $2 OR $3) ORDER BY m.created_at DESC`, [patientId, me, r.shared]);
  res.set('Cache-Control', 'no-store');
  res.json({ shared: r.shared, items: rows.map(view) });
});

// POST /api/documents/prescriptions : le médecin rédige une ordonnance
router.post('/prescriptions', requireRole('doctor'), async (req, res) => {
  const body = parse(prescriptionSchema, req.body, res);
  if (!body) return;
  const me = await myDoctorId(req.user.id);
  if (!me || !(await relation(me, body.patient_id)).linked) {
    return res.status(403).json({ error: 'Ordonnance possible seulement pour un patient avec qui vous avez un rendez-vous' });
  }
  const title = `Ordonnance du ${new Date().toLocaleDateString('fr-FR', { timeZone: 'Africa/Tunis' })}`;
  const { rows: [{ id }] } = await pool.query(
    `INSERT INTO medical_documents (patient_id, doctor_id, kind, title, notes, items) VALUES ($1, $2, 'prescription', $3, $4, $5) RETURNING id`,
    [body.patient_id, me, title, body.notes || null, JSON.stringify(body.items)]);
  const { rows: [doc] } = await pool.query(`SELECT ${META} ${FROM} WHERE m.id = $1`, [id]);
  res.status(201).json(view(doc));
  notifyPatient(doc);
});

// POST /api/documents : ajouter un fichier (patient pour lui-même, médecin pour un patient suivi)
router.post('/', async (req, res) => {
  const body = parse(uploadSchema, req.body, res);
  if (!body) return;
  let patientId = req.user.id;
  let doctorId = null;
  if (req.user.role === 'doctor') {
    doctorId = await myDoctorId(req.user.id);
    if (!body.patient_id || !doctorId || !(await relation(doctorId, body.patient_id)).linked) {
      return res.status(403).json({ error: 'Document possible seulement pour un patient avec qui vous avez un rendez-vous' });
    }
    patientId = body.patient_id;
  }
  const bytes = Buffer.from(body.file.data, 'base64');
  if (!bytes.length || bytes.length > MAX_BYTES) return res.status(413).json({ error: 'Fichier vide ou trop volumineux (5 Mo maximum)' });
  if (!SIGNATURES[body.file.type].every((b, i) => bytes[i] === b)) {
    return res.status(400).json({ error: 'Le contenu du fichier ne correspond pas à son format' });
  }
  const { rows: [{ id }] } = await pool.query(
    `INSERT INTO medical_documents (patient_id, doctor_id, kind, title, notes, file_name, mime_type, size_bytes, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [patientId, doctorId, body.kind, body.title, body.notes || null, body.file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_'),
      body.file.type, bytes.length, bytes]);
  const { rows: [doc] } = await pool.query(`SELECT ${META} ${FROM} WHERE m.id = $1`, [id]);
  res.status(201).json(view(doc));
  if (doctorId) notifyPatient(doc);
});

// GET /api/documents/:id : un document (sans le fichier)
router.get('/:id', async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const { rows: [doc] } = await pool.query(`SELECT ${META} ${FROM} WHERE m.id = $1`, [id]);
  if (!doc || !(await canRead(req.user, doc))) return res.status(404).json({ error: 'Document introuvable' });
  res.set('Cache-Control', 'no-store');
  res.json(view(doc));
});

// GET /api/documents/:id/file : le fichier joint
router.get('/:id/file', async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const { rows: [doc] } = await pool.query(
    'SELECT id, patient_id, doctor_id, file_name, mime_type, content FROM medical_documents WHERE id = $1', [id]);
  if (!doc || !doc.content || !(await canRead(req.user, doc))) return res.status(404).json({ error: 'Fichier introuvable' });
  res.set({
    'Content-Type': doc.mime_type, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(doc.file_name || `document-${id}`)}`,
  });
  res.send(doc.content);
});

// DELETE /api/documents/:id : le patient (tout son dossier) ou le médecin auteur
router.delete('/:id', async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const me = req.user.role === 'doctor' ? await myDoctorId(req.user.id) : null;
  const { rowCount } = await pool.query(
    `DELETE FROM medical_documents WHERE id = $1 AND (($2 = 'patient' AND patient_id = $3) OR ($2 = 'doctor' AND doctor_id = $4))`,
    [id, req.user.role, req.user.id, me]);
  if (!rowCount) return res.status(404).json({ error: 'Document introuvable' });
  res.status(204).end();
});

function notifyPatient(doc) {
  pool.query('SELECT email FROM users WHERE id = $1', [doc.patient_id])
    .then(({ rows: [u] }) => u && sendInBackground({ to: u.email, ...emails.newDocument(doc) }))
    .catch((err) => console.error('[e-mail] document', doc.id, ':', err.message));
}

module.exports = router;
