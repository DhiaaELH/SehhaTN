/** Espace administrateur : vérification des médecins, modération des avis, messages de contact, relecteurs médicaux.
 *  Réservé au rôle « admin » (un compte est promu par `npm run admin:grant -- email@exemple.tn`). */
const express = require('express');
const { z } = require('zod');
const pool = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { parse, idParam } = require('../lib/http');
const { sendInBackground } = require('../lib/mailer');
const emails = require('../lib/emails');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

const statusQuery = (values) => z.object({ status: z.enum(values).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) });

// GET /api/admin/overview : chiffres clés et éléments en attente
router.get('/overview', async (req, res) => {
  const { rows: [o] } = await pool.query(
    `SELECT (SELECT COUNT(*) FROM users WHERE NOT is_demo AND role = 'patient')::int AS patients,
            (SELECT COUNT(*) FROM doctors WHERE source = 'sehhatn' AND NOT is_demo)::int AS registered_doctors,
            (SELECT COUNT(*) FROM doctors WHERE source = 'sehhatn' AND NOT is_demo AND NOT verified)::int AS doctors_to_verify,
            (SELECT COUNT(*) FROM doctors WHERE source = 'osm')::int AS osm_doctors,
            (SELECT COUNT(*) FROM facilities)::int AS facilities,
            (SELECT COUNT(*) FROM appointments WHERE starts_at > NOW() AND status = 'confirmed')::int AS upcoming_appointments,
            (SELECT COUNT(*) FROM reviews WHERE NOT is_demo)::int AS reviews,
            (SELECT COUNT(*) FROM reviews WHERE status = 'pending')::int AS reviews_pending,
            (SELECT COUNT(*) FROM messages)::int AS messages,
            (SELECT COUNT(*) FROM contact_messages WHERE status = 'new')::int AS contact_new,
            (SELECT COUNT(*) FROM content_reviews WHERE status = 'approved')::int AS content_approved,
            ((SELECT COUNT(*) FROM symptoms) + (SELECT COUNT(*) FROM red_flags) + (SELECT COUNT(*) FROM conditions))::int AS content_total`);
  res.set('Cache-Control', 'no-store');
  res.json(o);
});

// GET /api/admin/doctors?status=pending|verified : médecins inscrits (hors démo et OpenStreetMap)
router.get('/doctors', async (req, res) => {
  const q = parse(statusQuery(['pending', 'verified']), req.query, res);
  if (!q) return;
  const { rows } = await pool.query(
    `SELECT d.id, d.name, d.specialty, d.governorate, d.city, d.phone, d.verified, d.verified_at, d.created_at,
            u.email, u.medical_reviewer,
            (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = d.id)::int AS appointments
       FROM doctors d JOIN users u ON u.id = d.user_id
      WHERE d.source = 'sehhatn' AND NOT d.is_demo
        AND ($1::text IS NULL OR d.verified = ($1 = 'verified'))
      ORDER BY d.verified, d.created_at DESC LIMIT $2`, [q.status ?? null, q.limit]);
  res.set('Cache-Control', 'no-store');
  res.json(rows);
});

// PATCH /api/admin/doctors/:id  { verified?, medical_reviewer? }
router.patch('/doctors/:id', async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = parse(z.object({ verified: z.boolean().optional(), medical_reviewer: z.boolean().optional() })
    .refine((b) => b.verified !== undefined || b.medical_reviewer !== undefined, 'Rien à modifier'), req.body, res);
  if (!body) return;
  const { rows: [d] } = await pool.query(
    `SELECT d.id, d.name, d.verified, d.user_id, u.email FROM doctors d JOIN users u ON u.id = d.user_id
      WHERE d.id = $1 AND d.source = 'sehhatn' AND NOT d.is_demo`, [id]);
  if (!d) return res.status(404).json({ error: 'Médecin introuvable' });
  if (body.verified !== undefined) {
    await pool.query(`UPDATE doctors SET verified = $1, verified_at = CASE WHEN $1 THEN NOW() END WHERE id = $2`, [body.verified, id]);
    if (body.verified && !d.verified) sendInBackground({ to: d.email, ...emails.doctorVerified(d) });
  }
  if (body.medical_reviewer !== undefined) {
    await pool.query('UPDATE users SET medical_reviewer = $1 WHERE id = $2', [body.medical_reviewer, d.user_id]);
  }
  const { rows: [out] } = await pool.query(
    `SELECT d.id, d.verified, d.verified_at, u.medical_reviewer FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = $1`, [id]);
  res.json(out);
});

// GET /api/admin/reviews?status=published|pending|rejected : avis des patients (hors démo)
router.get('/reviews', async (req, res) => {
  const q = parse(statusQuery(['published', 'pending', 'rejected']), req.query, res);
  if (!q) return;
  const { rows } = await pool.query(
    `SELECT r.id, r.rating, r.comment, r.status, r.doctor_reply, r.created_at, d.id AS doctor_id, d.name AS doctor_name, u.name AS author
       FROM reviews r JOIN doctors d ON d.id = r.doctor_id JOIN users u ON u.id = r.patient_id
      WHERE NOT r.is_demo AND ($1::text IS NULL OR r.status = $1)
      ORDER BY r.created_at DESC LIMIT $2`, [q.status ?? null, q.limit]);
  res.set('Cache-Control', 'no-store');
  res.json(rows);
});

// PATCH /api/admin/reviews/:id  { status: published | rejected }
router.patch('/reviews/:id', async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = parse(z.object({ status: z.enum(['published', 'rejected'], { error: 'Statut invalide' }) }), req.body, res);
  if (!body) return;
  const { rows: [r] } = await pool.query('UPDATE reviews SET status = $1 WHERE id = $2 RETURNING id, status', [body.status, id]);
  if (!r) return res.status(404).json({ error: 'Avis introuvable' });
  res.json(r);
});

// GET /api/admin/contact?status=new|in_progress|closed : messages du formulaire « Aide & contact »
router.get('/contact', async (req, res) => {
  const q = parse(statusQuery(['new', 'in_progress', 'closed']), req.query, res);
  if (!q) return;
  const { rows } = await pool.query(
    `SELECT id, name, email, topic, message, status, created_at, 'SEH-' || LPAD(id::text, 5, '0') AS reference
       FROM contact_messages WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC LIMIT $2`, [q.status ?? null, q.limit]);
  res.set('Cache-Control', 'no-store');
  res.json(rows);
});

// PATCH /api/admin/contact/:id  { status }
router.patch('/contact/:id', async (req, res) => {
  const id = idParam(req, res);
  if (!id) return;
  const body = parse(z.object({ status: z.enum(['new', 'in_progress', 'closed'], { error: 'Statut invalide' }) }), req.body, res);
  if (!body) return;
  const { rows: [m] } = await pool.query('UPDATE contact_messages SET status = $1 WHERE id = $2 RETURNING id, status', [body.status, id]);
  if (!m) return res.status(404).json({ error: 'Message introuvable' });
  res.json(m);
});

module.exports = router;
