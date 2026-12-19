/** Relecture médicale du contenu de l'orientation (symptômes, signes d'alerte, affections).
 *  Accès : administrateurs et médecins désignés « relecteurs » par un administrateur.
 *  Quand tout est validé, la mention « Relu par … » apparaît dans l'orientation et l'assistant. */
const express = require('express');
const { z } = require('zod');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { parse } = require('../lib/http');
const { invalidateKnowledge } = require('../lib/knowledge');
const { LEVELS } = require('../lib/care-levels');

const router = express.Router();

/** Relecteur autorisé : nom affiché dans la mention de relecture, ou null. */
async function reviewer(req) {
  const { rows: [u] } = await pool.query(
    `SELECT u.id, u.role, u.medical_reviewer, COALESCE(d.name, u.name) AS name
       FROM users u LEFT JOIN doctors d ON d.user_id = u.id WHERE u.id = $1`, [req.user.id]);
  return u && (u.role === 'admin' || (u.role === 'doctor' && u.medical_reviewer)) ? u : null;
}
router.use(requireAuth, async (req, res, next) => {
  req.reviewer = await reviewer(req);
  if (!req.reviewer) return res.status(403).json({ error: 'Réservé aux médecins relecteurs et aux administrateurs' });
  next();
});

const level = (n) => `${n} — ${LEVELS[n]?.fr ?? '?'}`;

// GET /api/review/items : tout le contenu à relire, avec l'état de la relecture
router.get('/items', async (req, res) => {
  const [symptoms, flags, links, conditions, reviews] = await Promise.all([
    pool.query(`SELECT s.*, sp.name_fr AS specialty FROM symptoms s LEFT JOIN specialties sp ON sp.slug = s.specialty_slug ORDER BY s.category, s.sort_order, s.key`),
    pool.query('SELECT * FROM red_flags ORDER BY level DESC, key'),
    pool.query('SELECT * FROM symptom_red_flags'),
    pool.query(`SELECT c.*, sp.name_fr AS specialty FROM conditions c LEFT JOIN specialties sp ON sp.slug = c.specialty_slug ORDER BY c.category, c.name_fr`),
    pool.query('SELECT * FROM content_reviews'),
  ]);
  const flagByKey = new Map(flags.rows.map((f) => [f.key, f]));
  const reviewOf = new Map(reviews.rows.map((r) => [`${r.item_type}:${r.item_key}`, {
    status: r.status, comment: r.comment, reviewer_name: r.reviewer_name, reviewed_at: r.reviewed_at }]));
  const items = [
    ...symptoms.rows.map((s) => ({
      type: 'symptom', key: s.key, title: s.label_fr, group: s.category,
      facts: [['Niveau de départ', level(s.base_level)], ['Spécialité', s.specialty ?? '—'], ['Soins à domicile possibles', s.self_care_ok ? 'oui' : 'non']],
      lists: [
        ['Signes d’alerte vérifiés', links.rows.filter((l) => l.symptom_key === s.key).map((l) => flagByKey.get(l.red_flag_key)?.question_fr).filter(Boolean)],
        ['Conseils', s.advice_fr], ['Mots reconnus', s.synonyms.length ? [s.synonyms.join(' · ')] : []],
      ],
    })),
    ...flags.rows.map((f) => ({
      type: 'red_flag', key: f.key, title: f.question_fr, group: f.is_global ? 'Signes vitaux (posés à tous)' : 'Signes liés à un symptôme',
      facts: [['Niveau si présent', level(f.level)]],
      lists: [['Conseil donné', [f.advice_fr]], ['Détection dans le texte libre', f.patterns.length ? [f.patterns.join(' · ')] : []]],
    })),
    ...conditions.rows.map((c) => ({
      type: 'condition', key: c.slug, title: c.name_fr, group: c.category,
      facts: [['Urgence', c.urgency], ['Spécialité', c.specialty ?? '—']],
      lists: [['Résumé', [c.summary_fr]], ['Symptômes', c.symptoms_fr], ['Soins à domicile', c.self_care_fr],
        ['Quand consulter', c.when_to_consult_fr], ['Prévention', c.prevention_fr]],
    })),
  ].map((it) => ({ ...it, lists: it.lists.filter(([, v]) => v?.length), review: reviewOf.get(`${it.type}:${it.key}`) ?? null }));
  res.set('Cache-Control', 'no-store');
  res.json({ reviewer: req.reviewer.name, items });
});

const TABLE = { symptom: ['symptoms', 'key'], red_flag: ['red_flags', 'key'], condition: ['conditions', 'slug'] };

// PUT /api/review/items/:type/:key  { status: approved | needs_change, comment? }
router.put('/items/:type/:key', async (req, res) => {
  const type = String(req.params.type);
  const key = String(req.params.key);
  if (!TABLE[type] || !/^[a-z0-9_-]{1,80}$/.test(key)) return res.status(400).json({ error: 'Élément invalide' });
  const body = parse(z.object({
    status: z.enum(['approved', 'needs_change'], { error: 'Statut invalide' }),
    comment: z.string().trim().max(1000).optional(),
  }).refine((b) => b.status === 'approved' || (b.comment ?? '').length >= 3, 'Indiquez ce qu’il faut corriger'), req.body, res);
  if (!body) return;
  const [table, col] = TABLE[type];
  const { rowCount } = await pool.query(`SELECT 1 FROM ${table} WHERE ${col} = $1`, [key]);
  if (!rowCount) return res.status(404).json({ error: 'Élément introuvable' });
  const { rows: [r] } = await pool.query(
    `INSERT INTO content_reviews (item_type, item_key, status, comment, reviewer_id, reviewer_name, reviewed_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (item_type, item_key) DO UPDATE SET status = EXCLUDED.status, comment = EXCLUDED.comment,
       reviewer_id = EXCLUDED.reviewer_id, reviewer_name = EXCLUDED.reviewer_name, reviewed_at = NOW()
     RETURNING status, comment, reviewer_name, reviewed_at`,
    [type, key, body.status, body.comment || null, req.reviewer.id, req.reviewer.name]);
  invalidateKnowledge();   // la mention de relecture est recalculée au prochain appel
  res.json(r);
});

module.exports = router;
