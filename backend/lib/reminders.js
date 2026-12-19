/** Rappels de rendez-vous : un e-mail au patient la veille (entre 2 h et 26 h avant le rendez-vous). */
const pool = require('../db');
const { sendMail } = require('./mailer');
const emails = require('./emails');

/** Envoie les rappels dus et renvoie leur nombre. Chaque rendez-vous est d'abord « réservé » (reminder_sent_at)
 *  dans la même requête : deux exécutions simultanées n'envoient jamais deux fois le même rappel. */
async function sendDueReminders() {
  const { rows } = await pool.query(
    `UPDATE appointments a SET reminder_sent_at = NOW()
       FROM doctors d, users p
      WHERE d.id = a.doctor_id AND p.id = a.patient_id
        AND a.status = 'confirmed' AND a.reminder_sent_at IS NULL
        AND a.starts_at > NOW() + interval '2 hours' AND a.starts_at <= NOW() + interval '26 hours'
        AND a.created_at < NOW() - interval '1 hour'          -- réservé à l'instant : l'e-mail de confirmation suffit
    RETURNING a.id, a.starts_at, d.name AS doctor_name, d.address, d.city, d.phone, p.name AS patient_name, p.email AS patient_email`);
  let sent = 0;
  for (const a of rows) {
    try { await sendMail({ to: a.patient_email, ...emails.reminder(a) }); sent += 1; }
    catch (err) { console.error(`[rappel] rendez-vous ${a.id} :`, err.message); }
  }
  return { due: rows.length, sent };
}

module.exports = { sendDueReminders };
