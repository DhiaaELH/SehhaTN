/** Envoi d'e-mails par l'API HTTP de Brevo (offre gratuite : 300 e-mails par jour).
 *  On passe par HTTP et non par SMTP : l'offre gratuite de Render bloque le SMTP sortant.
 *
 *    BREVO_API_KEY   clé d'API Brevo (Paramètres → SMTP & API → Clés API)
 *    MAIL_FROM       adresse d'expédition validée dans Brevo (Expéditeurs)
 *
 *  Sans ces variables, rien n'est envoyé : l'e-mail est seulement journalisé (« e-mail simulé »), adresse masquée.
 *  Un e-mail qui échoue ne fait jamais échouer l'action de l'utilisateur (réservation, annulation…). */

const mask = (email) => String(email).replace(/^(.)[^@]*(@.*)$/, '$1***$2');
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const configured = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM);

async function sendMail({ to, subject, text, html }) {
  if (process.env.NODE_ENV === 'test') return { simulated: true };
  if (!configured()) {
    console.log(`[e-mail simulé] « ${subject} » → ${mask(to)}`);
    return { simulated: true };
  }
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'SehhaTN', email: process.env.MAIL_FROM },
      to: [{ email: to }], subject, textContent: text, htmlContent: html,
    }),
  });
  if (!res.ok) throw new Error(`Brevo HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  console.log(`[e-mail] « ${subject} » → ${mask(to)}`);
  return { sent: true };
}

/** Envoi « au mieux », sans attendre : l'erreur éventuelle est journalisée. */
function sendInBackground(mail) {
  sendMail(mail).catch((err) => console.error('[e-mail] échec :', err.message));
}

module.exports = { sendMail, sendInBackground, escapeHtml, mask, configured };
