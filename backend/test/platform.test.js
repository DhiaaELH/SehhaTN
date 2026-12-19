// Tests d'intégration : espace administrateur, relecture médicale, ordonnances et documents, rappels par e-mail.
// Base PostgreSQL requise ; les comptes @test.sehhatn.tn et les données liées sont supprimés à la fin.
process.env.NODE_ENV = 'test';
process.env.CRON_SECRET = 'secret-de-test-0123456789';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../app');
const pool = require('../db');

let server;
let base;
const stamp = Date.now();
const reviewedKeys = [];

async function api(path, { method = 'GET', body, token, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
async function register(role, name) {
  const email = `pf-${role}-${stamp}-${Math.random().toString(36).slice(2, 7)}@test.sehhatn.tn`;
  const r = await api('/auth/register', { method: 'POST', body: { name, email, password: 'motdepasse-test', role } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { ...r.body, email };
}
async function doctorWithProfile(name) {
  const doc = await register('doctor', name);
  const prof = await api('/doctors/me', { method: 'POST', token: doc.token, body: { specialty: 'Médecin généraliste', governorate: 'Sfax', city: 'Sfax' } });
  assert.equal(prof.status, 201, JSON.stringify(prof.body));
  return { ...doc, doctorId: prof.body.id };
}
/** Compte administrateur : promu en base, puis reconnecté (le rôle est inscrit dans le jeton). */
async function admin() {
  const u = await register('patient', 'Admin Test');
  await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [u.user.id]);
  const r = await api('/auth/login', { method: 'POST', body: { email: u.email, password: 'motdepasse-test' } });
  return r.body;
}
const link = (doctorId, patientId, when = "NOW() + interval '5 days'") => pool.query(
  `INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at) VALUES ($1, $2, ${when}, ${when} + interval '30 minutes') RETURNING id`,
  [doctorId, patientId]);

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  for (const [type, key] of reviewedKeys) await pool.query('DELETE FROM content_reviews WHERE item_type = $1 AND item_key = $2', [type, key]);
  await pool.query(`DELETE FROM doctors WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@test.sehhatn.tn')`);
  await pool.query(`DELETE FROM users WHERE email LIKE '%@test.sehhatn.tn'`);
  await pool.query(`DELETE FROM contact_messages WHERE email LIKE '%@test.sehhatn.tn'`);
  server.close();
  await pool.end();
});

test('administration : réservée aux administrateurs, vérification des médecins, avis et contact', async () => {
  const boss = await admin();
  const patient = await register('patient', 'Patient Avis');
  const doctor = await doctorWithProfile('Dr Avérifier');
  assert.equal((await api('/admin/overview', { token: patient.token })).status, 403);

  const overview = await api('/admin/overview', { token: boss.token });
  assert.equal(overview.status, 200);
  assert.ok(overview.body.doctors_to_verify >= 1 && overview.body.content_total > 50);

  const pending = await api('/admin/doctors?status=pending', { token: boss.token });
  assert.ok(pending.body.some((d) => d.id === doctor.doctorId && d.email === doctor.email));
  const ok = await api(`/admin/doctors/${doctor.doctorId}`, { method: 'PATCH', token: boss.token, body: { verified: true } });
  assert.equal(ok.body.verified, true);
  assert.equal((await api(`/doctors/${doctor.doctorId}`)).body.verified, true);

  // Avis : un rendez-vous passé permet d'en laisser un ; l'administrateur peut le masquer
  await link(doctor.doctorId, patient.user.id, "NOW() - interval '2 days'");
  const review = await api(`/doctors/${doctor.doctorId}/reviews`, { method: 'POST', token: patient.token, body: { rating: 2, comment: 'Avis à modérer' } });
  assert.equal(review.status, 201);
  const hidden = await api(`/admin/reviews/${review.body.id}`, { method: 'PATCH', token: boss.token, body: { status: 'rejected' } });
  assert.equal(hidden.body.status, 'rejected');
  assert.equal((await api(`/doctors/${doctor.doctorId}/reviews`)).body.total, 0);

  const contact = await api('/contact', { method: 'POST', body: { name: 'Test', email: `c-${stamp}@test.sehhatn.tn`, topic: 'bug', message: 'Un message de test assez long.' } });
  const inbox = await api('/admin/contact?status=new', { token: boss.token });
  assert.ok(inbox.body.some((m) => m.reference === contact.body.reference));
  const closed = await api(`/admin/contact/${contact.body.id}`, { method: 'PATCH', token: boss.token, body: { status: 'closed' } });
  assert.equal(closed.body.status, 'closed');
});

test('relecture médicale : médecins relecteurs désignés, mention « relu par » calculée', async () => {
  const boss = await admin();
  const doctor = await doctorWithProfile('Dr Relecteur Test');
  assert.equal((await api('/review/items', { token: doctor.token })).status, 403);
  await api(`/admin/doctors/${doctor.doctorId}`, { method: 'PATCH', token: boss.token, body: { medical_reviewer: true } });
  assert.equal((await api('/auth/me', { token: doctor.token })).body.medical_reviewer, true);

  const list = await api('/review/items', { token: doctor.token });
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length > 50);
  const symptom = list.body.items.find((i) => i.type === 'symptom');
  assert.ok(symptom.facts.length && symptom.lists.length);

  const bad = await api(`/review/items/symptom/${symptom.key}`, { method: 'PUT', token: doctor.token, body: { status: 'needs_change' } });
  assert.equal(bad.status, 400, 'un commentaire est exigé pour demander une correction');
  reviewedKeys.push(['symptom', symptom.key]);
  const done = await api(`/review/items/symptom/${symptom.key}`, { method: 'PUT', token: doctor.token, body: { status: 'approved' } });
  assert.equal(done.status, 200);
  assert.equal(done.body.reviewer_name, 'Dr Relecteur Test');
  assert.equal((await api('/review/items/symptom/inexistant', { method: 'PUT', token: doctor.token, body: { status: 'approved' } })).status, 404);

  const catalog = await api('/triage/catalog?lang=fr');
  assert.ok(catalog.body.protocol.review_progress.approved >= 1);
  assert.equal(catalog.body.protocol.reviewed_by, null, 'pas de « relu par » tant que tout n’est pas validé');
});

test('ordonnances et documents : dossier du patient, accès des médecins, fichiers vérifiés', async () => {
  const patient = await register('patient', 'Patient Dossier');
  const doctor = await doctorWithProfile('Dr Ordonnance');
  const other = await doctorWithProfile('Dr Étranger');
  const pdf = Buffer.from('%PDF-1.4\n% résultat de test\n%%EOF').toString('base64');

  const upload = await api('/documents', { method: 'POST', token: patient.token, body: {
    kind: 'lab_result', title: 'Bilan sanguin', file: { name: 'bilan.pdf', type: 'application/pdf', data: pdf } } });
  assert.equal(upload.status, 201, JSON.stringify(upload.body));
  assert.equal(upload.body.has_file, true);
  const fake = await api('/documents', { method: 'POST', token: patient.token, body: {
    kind: 'other', title: 'Faux PDF', file: { name: 'x.pdf', type: 'application/pdf', data: Buffer.from('MZ exécutable').toString('base64') } } });
  assert.equal(fake.status, 400, 'le contenu doit correspondre au format annoncé');

  const rx = { patient_id: patient.user.id, items: [{ name: 'Paracétamol 1 g', dosage: '1 comprimé', frequency: '3 fois par jour', duration: '5 jours' }] };
  assert.equal((await api('/documents/prescriptions', { method: 'POST', token: doctor.token, body: rx })).status, 403);
  await link(doctor.doctorId, patient.user.id);
  const prescription = await api('/documents/prescriptions', { method: 'POST', token: doctor.token, body: { ...rx, notes: 'Boire beaucoup d’eau.' } });
  assert.equal(prescription.status, 201, JSON.stringify(prescription.body));
  assert.equal(prescription.body.items[0].name, 'Paracétamol 1 g');
  assert.equal(prescription.body.doctor_name, 'Dr Ordonnance');

  assert.equal((await api('/documents/me', { token: patient.token })).body.length, 2);
  // Carte non partagée : le médecin ne voit que ce qu'il a rédigé
  let seen = await api(`/documents/patients/${patient.user.id}`, { token: doctor.token });
  assert.equal(seen.body.shared, false);
  assert.deepEqual(seen.body.items.map((d) => d.kind), ['prescription']);
  assert.equal((await api(`/documents/${upload.body.id}/file`, { token: doctor.token })).status, 404);
  await api('/health-card/me', { method: 'PUT', token: patient.token, body: { share_with_doctors: true } });
  seen = await api(`/documents/patients/${patient.user.id}`, { token: doctor.token });
  assert.equal(seen.body.items.length, 2);
  const file = await api(`/documents/${upload.body.id}/file`, { token: doctor.token });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal(file.body.toString('base64'), pdf);

  // Un médecin sans rendez-vous avec ce patient ne voit rien
  assert.equal((await api(`/documents/patients/${patient.user.id}`, { token: other.token })).status, 404);
  assert.equal((await api(`/documents/${prescription.body.id}`, { token: other.token })).status, 404);

  assert.equal((await api(`/documents/${upload.body.id}`, { method: 'DELETE', token: patient.token })).status, 204);
  assert.equal((await api('/documents/me', { token: patient.token })).body.length, 1);
  assert.equal((await api('/auth/me/export', { token: patient.token })).body.medical_documents.length, 1);
});

test('rappels : tâche protégée par un secret, un seul rappel par rendez-vous', async () => {
  const patient = await register('patient', 'Patient Rappel');
  const doctor = await doctorWithProfile('Dr Rappel');
  const { rows: [a] } = await link(doctor.doctorId, patient.user.id, "NOW() + interval '20 hours'");
  await pool.query(`UPDATE appointments SET created_at = NOW() - interval '3 days' WHERE id = $1`, [a.id]);

  assert.equal((await api('/jobs/reminders', { method: 'POST' })).status, 401);
  assert.equal((await api('/jobs/reminders', { method: 'POST', headers: { Authorization: 'Bearer mauvais-secret-0123456789' } })).status, 401);
  const auth = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
  const first = await api('/jobs/reminders', { method: 'POST', headers: auth });
  assert.equal(first.status, 200);
  assert.ok(first.body.due >= 1);
  const { rows: [after1] } = await pool.query('SELECT reminder_sent_at FROM appointments WHERE id = $1', [a.id]);
  assert.ok(after1.reminder_sent_at, 'le rendez-vous est marqué comme rappelé');
  const second = await api('/jobs/reminders', { method: 'POST', headers: auth });
  assert.equal(second.body.due, 0, 'jamais deux rappels pour le même rendez-vous');
});
