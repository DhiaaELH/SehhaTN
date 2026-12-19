// Tests d'intégration de la messagerie patient ↔ médecin (base PostgreSQL requise, comptes @test.sehhatn.tn supprimés à la fin).
process.env.NODE_ENV = 'test';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../app');
const pool = require('../db');

let server;
let base;
const stamp = Date.now();

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function register(role, name) {
  const email = `msg-${role}-${stamp}-${Math.random().toString(36).slice(2, 7)}@test.sehhatn.tn`;
  const r = await api('/auth/register', { method: 'POST', body: { name, email, password: 'motdepasse-test', role } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
async function doctorWithProfile(name) {
  const doc = await register('doctor', name);
  const prof = await api('/doctors/me', { method: 'POST', token: doc.token, body: { specialty: 'Médecin généraliste', governorate: 'Tunis', city: 'Tunis' } });
  assert.equal(prof.status, 201, JSON.stringify(prof.body));
  return { ...doc, doctorId: prof.body.id };
}
/** Rendez-vous inséré directement : la réservation par l'API exige des créneaux réels. */
const link = (doctorId, patientId) => pool.query(
  `INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at) VALUES ($1, $2, NOW() + interval '5 days', NOW() + interval '5 days 30 minutes')`,
  [doctorId, patientId]);

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  await pool.query(`DELETE FROM doctors WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@test.sehhatn.tn')`);
  await pool.query(`DELETE FROM users WHERE email LIKE '%@test.sehhatn.tn'`);
  server.close();
  await pool.end();
});

test('messagerie : réservée aux patients et médecins ayant un rendez-vous en commun', async () => {
  const patient = await register('patient', 'Yasmine Test');
  const doctor = await doctorWithProfile('Dr Messagerie Test');
  const stranger = await doctorWithProfile('Dr Inconnu');

  assert.equal((await api('/messages/threads')).status, 401);
  // Sans rendez-vous : impossible d'écrire
  const refused = await api(`/messages/with/${doctor.doctorId}`, { method: 'POST', token: patient.token, body: { body: 'Bonjour' } });
  assert.equal(refused.status, 403);
  assert.equal((await api(`/messages/with/${doctor.doctorId}`, { token: patient.token })).status, 403);

  await link(doctor.doctorId, patient.user.id);
  // Le médecin apparaît comme interlocuteur possible, sans message
  const contacts = await api('/messages/threads', { token: patient.token });
  assert.equal(contacts.status, 200);
  assert.ok(contacts.body.some((t) => t.with.id === doctor.doctorId && t.last === null));

  assert.equal((await api(`/messages/with/${doctor.doctorId}`, { method: 'POST', token: patient.token, body: { body: '   ' } })).status, 400);
  const sent = await api(`/messages/with/${doctor.doctorId}`, { method: 'POST', token: patient.token, body: { body: 'Bonjour docteur, faut-il venir à jeun ?' } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.from_me, true);

  // Côté médecin : 1 non lu, l'interlocuteur est le patient
  assert.equal((await api('/messages/unread', { token: doctor.token })).body.count, 1);
  const threads = await api('/messages/threads', { token: doctor.token });
  const t = threads.body.find((x) => x.with.id === patient.user.id);
  assert.equal(t.with.name, 'Yasmine Test');
  assert.equal(t.unread, 1);
  assert.equal(t.last.from_me, false);

  // Ouvrir la conversation marque le message comme lu
  const conv = await api(`/messages/with/${patient.user.id}`, { token: doctor.token });
  assert.equal(conv.status, 200);
  assert.equal(conv.body.can_write, true);
  assert.equal(conv.body.messages.length, 1);
  assert.equal((await api('/messages/unread', { token: doctor.token })).body.count, 0);

  const reply = await api(`/messages/with/${patient.user.id}`, { method: 'POST', token: doctor.token, body: { body: 'Oui, 8 heures à jeun.' } });
  assert.equal(reply.status, 201);
  // Le patient récupère seulement les nouveaux messages avec ?after=
  const fresh = await api(`/messages/with/${doctor.doctorId}?after=${sent.body.id}`, { token: patient.token });
  assert.deepEqual(fresh.body.messages.map((m) => m.body), ['Oui, 8 heures à jeun.']);

  // Un autre médecin ne voit rien et ne peut pas écrire à ce patient
  assert.equal((await api(`/messages/with/${patient.user.id}`, { token: stranger.token })).status, 403);
  assert.equal((await api('/messages/threads', { token: stranger.token })).body.length, 0);

  // Les messages font partie de l'export des données
  const exported = await api('/auth/me/export', { token: patient.token });
  assert.equal(exported.body.messages.length, 2);
});

test('messagerie : pas de message vers une fiche sans compte (démo ou OpenStreetMap)', async () => {
  const patient = await register('patient', 'Patient Démo Test');
  const { rows: [demo] } = await pool.query('SELECT id FROM doctors WHERE user_id IS NULL LIMIT 1');
  if (!demo) return;
  await link(demo.id, patient.user.id);
  const r = await api(`/messages/with/${demo.id}`, { method: 'POST', token: patient.token, body: { body: 'Bonjour' } });
  assert.equal(r.status, 409);
});
