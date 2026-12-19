/** Modèles des e-mails envoyés par SehhaTN (texte brut + HTML simple, toujours à l'heure de Tunis). */
const { escapeHtml } = require('./mailer');

const SITE = process.env.SITE_URL || 'https://dhiaaelh.github.io/SehhaTN/';

/** « samedi 21 décembre à 09:00 » */
const when = (date) => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tunis',
}).format(new Date(date));

/** Mise en page commune : titre, paragraphes, bouton vers le site. */
function layout(title, paragraphs, button = { label: 'Ouvrir SehhaTN', href: SITE }) {
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#eff4ff;font-family:Segoe UI,Arial,sans-serif;color:#0b325e">
<div style="max-width:560px;margin:24px auto;background:#fff;border-radius:14px;padding:28px;border:1px solid #dbe5f3">
<div style="font-weight:800;font-size:20px;margin-bottom:16px">Sehha<span style="color:#00a6b8">TN</span></div>
<h1 style="font-size:19px;margin:0 0 14px">${escapeHtml(title)}</h1>
${paragraphs.map((p) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px">${escapeHtml(p)}</p>`).join('')}
<p style="margin:22px 0 0"><a href="${escapeHtml(button.href)}" style="background:#0b325e;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:700">${escapeHtml(button.label)}</a></p>
<p style="font-size:12px;color:#6b7a8c;margin:24px 0 0">En cas d’urgence, appelez le SAMU au 190. Cet e-mail vous est envoyé par SehhaTN suite à une action sur votre compte.</p>
</div></body></html>`;
  return { html, text: [title, '', ...paragraphs, '', `${button.label} : ${button.href}`, '', 'En cas d’urgence, appelez le SAMU au 190.'].join('\n') };
}

const place = (a) => [a.address, a.city].filter(Boolean).join(', ');

module.exports = {
  /** Au patient, juste après la réservation. */
  bookingConfirmed: (a) => ({
    subject: `Rendez-vous confirmé avec ${a.doctor_name}`,
    ...layout('Votre rendez-vous est confirmé', [
      `Bonjour ${a.patient_name},`,
      `Votre rendez-vous avec ${a.doctor_name} (${a.specialty}) est confirmé pour le ${when(a.starts_at)}.`,
      ...(place(a) ? [`Adresse : ${place(a)}.`] : []),
      'Vous recevrez un rappel la veille. En cas d’empêchement, annulez depuis votre espace pour libérer le créneau.',
    ], { label: 'Voir mes rendez-vous', href: SITE + 'account' }),
  }),
  /** Au médecin, quand un patient réserve. */
  newAppointment: (a) => ({
    subject: `Nouveau rendez-vous : ${a.patient_name}, ${when(a.starts_at)}`,
    ...layout('Nouveau rendez-vous', [
      `Bonjour ${a.doctor_name},`,
      `${a.patient_name} a réservé un rendez-vous le ${when(a.starts_at)}.`,
      ...(a.note ? [`Motif indiqué : « ${a.note} »`] : []),
    ], { label: 'Voir mon agenda', href: SITE + 'account' }),
  }),
  /** Au patient, la veille (tâche planifiée). */
  reminder: (a) => ({
    subject: `Rappel : rendez-vous ${when(a.starts_at)}`,
    ...layout('Rappel de votre rendez-vous', [
      `Bonjour ${a.patient_name},`,
      `Nous vous rappelons votre rendez-vous avec ${a.doctor_name} le ${when(a.starts_at)}.`,
      ...(place(a) ? [`Adresse : ${place(a)}.`] : []),
      ...(a.phone ? [`Téléphone du cabinet : ${a.phone}.`] : []),
      'Si vous ne pouvez pas venir, merci d’annuler depuis votre espace.',
    ], { label: 'Gérer mon rendez-vous', href: SITE + 'account' }),
  }),
  /** À l'autre partie, quand un rendez-vous est annulé. */
  cancelled: (a, byDoctor) => ({
    subject: `Rendez-vous annulé : ${when(a.starts_at)}`,
    ...layout('Rendez-vous annulé', [
      byDoctor
        ? `Bonjour ${a.patient_name}, ${a.doctor_name} a dû annuler votre rendez-vous du ${when(a.starts_at)}. Vous pouvez choisir un autre créneau sur SehhaTN.`
        : `Bonjour ${a.doctor_name}, ${a.patient_name} a annulé son rendez-vous du ${when(a.starts_at)}. Le créneau est de nouveau disponible.`,
    ], byDoctor ? { label: 'Reprendre rendez-vous', href: `${SITE}doctors/${a.doctor_id}` } : undefined),
  }),
  /** Au médecin, quand un administrateur vérifie son profil. */
  doctorVerified: (d) => ({
    subject: 'Votre profil SehhaTN est vérifié',
    ...layout('Profil vérifié', [
      `Bonjour ${d.name},`,
      'Votre profil professionnel a été vérifié par l’équipe SehhaTN : le badge « Profil vérifié » apparaît désormais sur votre fiche.',
    ], { label: 'Voir ma fiche', href: `${SITE}doctors/${d.id}` }),
  }),
  /** Au patient, quand un médecin ajoute une ordonnance ou un document. */
  newDocument: (d) => ({
    subject: `Nouveau document dans votre dossier : ${d.title}`,
    ...layout('Nouveau document', [
      `Bonjour ${d.patient_name},`,
      `${d.doctor_name} a ajouté « ${d.title} » à votre dossier SehhaTN.`,
    ], { label: 'Voir mes documents', href: SITE + 'account' }),
  }),
  when,
};
