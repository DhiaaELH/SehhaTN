/** Tâches planifiées, déclenchées de l'extérieur avec le secret CRON_SECRET (voir .github/workflows/reminders.yml).
 *  Un minuteur interne ne suffirait pas : l'offre gratuite de Render met le serveur en veille. */
const crypto = require('crypto');
const express = require('express');
const { sendDueReminders } = require('../lib/reminders');

const router = express.Router();

function checkSecret(req, res) {
  const secret = process.env.CRON_SECRET || '';
  if (secret.length < 16) { res.status(503).json({ error: 'Tâches planifiées désactivées (CRON_SECRET non défini)' }); return false; }
  const given = Buffer.from((req.headers.authorization || '').replace(/^Bearer /, ''));
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    res.status(401).json({ error: 'Secret invalide' });
    return false;
  }
  return true;
}

// POST /api/jobs/reminders : envoie les rappels des rendez-vous du lendemain
router.post('/reminders', async (req, res) => {
  if (!checkSecret(req, res)) return;
  res.json(await sendDueReminders());
});

module.exports = router;
