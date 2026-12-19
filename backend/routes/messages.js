/** Messagerie entre un patient et un médecin.
 *  - Une conversation relie un patient et un médecin qui ont (ou ont eu) au moins un rendez-vous ensemble :
 *    personne ne peut écrire à un inconnu.
 *  - Le médecin doit avoir un compte SehhaTN (les fiches de démonstration ou OpenStreetMap ne reçoivent pas de messages).
 *  - Les messages reçus sont marqués comme lus à l'ouverture de la conversation.
 *  Pour le patient, l'interlocuteur est identifié par l'id de la fiche médecin ; pour le médecin, par l'id du patient. */
const express = require('express');
const { z } = require('zod');
const pool = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { parse, idParam } = require('../lib/http');

const router = express.Router();
router.use(requireAuth, requireRole('patient', 'doctor'));

const messageSchema = z.object({
  body: z.string().trim().min(1, 'Message vide').max(2000, 'Message trop long (2000 caractères maximum)'),
});
const afterQuery = z.object({ after: z.coerce.number().int().min(0).default(0) });

/** Rôle dans la messagerie : le patient, ou la fiche du médecin connecté. null si le médecin n'a pas encore de fiche. */
async function whoAmI(req) {
  if (req.user.role === 'patient') return { role: 'patient', id: req.user.id };
  const { rows: [d] } = await pool.query('SELECT id FROM doctors WHERE user_id = $1', [req.user.id]);
  return d ? { role: 'doctor', id: d.id } : null;
}

/** Le couple (médecin, patient) d'une conversation avec `otherId`, et ce qui est permis. */
async function pairWith(me, otherId) {
  const [doctorId, patientId] = me.role === 'patient' ? [otherId, me.id] : [me.id, otherId];
  const { rows: [p] } = await pool.query(
    `SELECT d.id AS doctor_id, d.name AS doctor_name, d.specialty, d.photo_url, d.user_id IS NOT NULL AS doctor_has_account,
            u.id AS patient_id, u.name AS patient_name,
            EXISTS (SELECT 1 FROM appointments a WHERE a.doctor_id = d.id AND a.patient_id = u.id) AS linked
       FROM doctors d CROSS JOIN users u
      WHERE d.id = $1 AND u.id = $2 AND u.role = 'patient'`, [doctorId, patientId]);
  return p ?? null;
}

/** Interlocuteur tel que l'affiche l'interface. */
const counterpart = (me, p) => (me.role === 'patient'
  ? { id: p.doctor_id, name: p.doctor_name, specialty: p.specialty, photo_url: p.photo_url }
  : { id: p.patient_id, name: p.patient_name, specialty: null, photo_url: null });

// GET /api/messages/unread : nombre de messages non lus (pastille de l'en-tête)
router.get('/unread', async (req, res) => {
  const me = await whoAmI(req);
  if (!me) return res.json({ count: 0 });
  const col = me.role === 'patient' ? 'patient_id' : 'doctor_id';
  const { rows: [r] } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM messages WHERE ${col} = $1 AND sender <> $2 AND read_at IS NULL`, [me.id, me.role]);
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

// GET /api/messages/threads : conversations existantes + interlocuteurs possibles (rendez-vous en commun)
router.get('/threads', async (req, res) => {
  const me = await whoAmI(req);
  if (!me) return res.json([]);
  const mine = me.role === 'patient' ? 'patient_id' : 'doctor_id';
  const { rows: threads } = await pool.query(
    `SELECT t.doctor_id, t.patient_id, t.body, t.sender, t.created_at, t.unread,
            d.name AS doctor_name, d.specialty, d.photo_url, u.name AS patient_name
       FROM (SELECT DISTINCT ON (m.doctor_id, m.patient_id) m.doctor_id, m.patient_id, m.body, m.sender, m.created_at,
                    COUNT(*) FILTER (WHERE m.read_at IS NULL AND m.sender <> $2) OVER (PARTITION BY m.doctor_id, m.patient_id)::int AS unread
               FROM messages m WHERE m.${mine} = $1
              ORDER BY m.doctor_id, m.patient_id, m.id DESC) t
       JOIN doctors d ON d.id = t.doctor_id
       JOIN users u ON u.id = t.patient_id
      ORDER BY t.created_at DESC LIMIT 100`, [me.id, me.role]);
  // Interlocuteurs avec qui on a un rendez-vous mais pas encore de message
  const { rows: contacts } = await pool.query(me.role === 'patient'
    ? `SELECT DISTINCT d.id AS doctor_id, $1::int AS patient_id, d.name AS doctor_name, d.specialty, d.photo_url, NULL AS patient_name
         FROM appointments a JOIN doctors d ON d.id = a.doctor_id WHERE a.patient_id = $1 AND d.user_id IS NOT NULL`
    : `SELECT DISTINCT $1::int AS doctor_id, u.id AS patient_id, NULL AS doctor_name, NULL AS specialty, NULL AS photo_url, u.name AS patient_name
         FROM appointments a JOIN users u ON u.id = a.patient_id WHERE a.doctor_id = $1`, [me.id]);
  const key = (r) => `${r.doctor_id}:${r.patient_id}`;
  const seen = new Set(threads.map(key));
  const items = [...threads, ...contacts.filter((c) => !seen.has(key(c)))].map((r) => ({
    with: counterpart(me, r),
    last: r.body ? { body: r.body.slice(0, 140), from_me: r.sender === me.role, at: r.created_at } : null,
    unread: r.unread ?? 0,
  }));
  res.set('Cache-Control', 'no-store');
  res.json(items);
});

// GET /api/messages/with/:id?after=  : messages d'une conversation (les nouveaux seulement si `after` est fourni)
router.get('/with/:id', async (req, res) => {
  const otherId = idParam(req, res);
  if (!otherId) return;
  const q = parse(afterQuery, req.query, res);
  if (!q) return;
  const me = await whoAmI(req);
  const pair = me && await pairWith(me, otherId);
  if (!pair) return res.status(404).json({ error: 'Conversation introuvable' });
  const { rows } = await pool.query(
    `SELECT id, sender, body, created_at, read_at FROM messages
      WHERE doctor_id = $1 AND patient_id = $2 AND id > $3 ORDER BY id DESC LIMIT 200`,
    [pair.doctor_id, pair.patient_id, q.after]);
  if (!pair.linked && !rows.length && !q.after) {
    return res.status(403).json({ error: 'La messagerie s’ouvre après une première prise de rendez-vous avec ce médecin.' });
  }
  await pool.query(
    `UPDATE messages SET read_at = NOW() WHERE doctor_id = $1 AND patient_id = $2 AND sender <> $3 AND read_at IS NULL`,
    [pair.doctor_id, pair.patient_id, me.role]);
  res.set('Cache-Control', 'no-store');
  res.json({
    with: counterpart(me, pair),
    can_write: pair.linked && pair.doctor_has_account,
    messages: rows.reverse().map((m) => ({ id: Number(m.id), from_me: m.sender === me.role, body: m.body, created_at: m.created_at, read: !!m.read_at })),
  });
});

// POST /api/messages/with/:id  { "body": "..." }
router.post('/with/:id', async (req, res) => {
  const otherId = idParam(req, res);
  if (!otherId) return;
  const msg = parse(messageSchema, req.body, res);
  if (!msg) return;
  const me = await whoAmI(req);
  if (!me) return res.status(403).json({ error: 'Créez d’abord votre fiche médecin.' });
  const pair = await pairWith(me, otherId);
  if (!pair) return res.status(404).json({ error: 'Conversation introuvable' });
  if (!pair.linked) return res.status(403).json({ error: 'La messagerie s’ouvre après une première prise de rendez-vous avec ce médecin.' });
  if (!pair.doctor_has_account) return res.status(409).json({ error: 'Ce praticien n’a pas de compte SehhaTN et ne peut pas recevoir de messages.' });
  const { rows: [m] } = await pool.query(
    `INSERT INTO messages (doctor_id, patient_id, sender, body) VALUES ($1, $2, $3, $4) RETURNING id, body, created_at`,
    [pair.doctor_id, pair.patient_id, me.role, msg.body]);
  res.status(201).json({ id: Number(m.id), from_me: true, body: m.body, created_at: m.created_at, read: false });
});

module.exports = router;
