// Tests unitaires de l'import OpenStreetMap : classement des fiches, spécialités, horaires (sans base de données).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { kindOf, specialtyOf, humanHours, toRecord, buildSnapshot } = require('../db/import-osm');

test('type de lieu : balises OSM et nom', () => {
  assert.equal(kindOf({ amenity: 'pharmacy', name: 'Pharmacie de nuit' }), 'pharmacy');
  assert.equal(kindOf({ amenity: 'hospital', name: 'Hôpital Charles Nicolle' }), 'hospital');
  assert.equal(kindOf({ healthcare: 'laboratory', name: 'Centre IRM El Manar' }), 'radiology');   // le nom l'emporte
  assert.equal(kindOf({ amenity: 'clinic', name: 'Laboratoire d’analyses Pasteur' }), 'laboratory');
  assert.equal(kindOf({ amenity: 'doctors', name: 'المركز الطبي' }), 'clinic');                      // centre médical, pas un praticien
  assert.equal(kindOf({ amenity: 'doctors', name: 'Dr Ali Ben Salah' }), 'doctor');
  assert.equal(kindOf({ amenity: 'dentist', name: 'Mr X prothésiste dentaire' }), null);
  assert.equal(kindOf({ amenity: 'veterinary', name: 'Cabinet vétérinaire' }), null);
});

test('spécialité d’un cabinet', () => {
  assert.equal(specialtyOf({ amenity: 'dentist', name: 'Dr Fida' }), 'Dentiste');
  assert.equal(specialtyOf({ amenity: 'doctors', 'healthcare:speciality': 'paediatrics' }), 'Pédiatre');
  assert.equal(specialtyOf({ amenity: 'doctors', name: 'Docteur Ftouh Gynécologie' }), 'Gynécologue');
  assert.equal(specialtyOf({ amenity: 'doctors', name: 'عيادة الدكتور محمد - طب عام' }), 'Médecin généraliste');
  assert.equal(specialtyOf({ amenity: 'doctors', name: 'Dr Guermassi Khaled' }), 'Médecin généraliste');
  assert.equal(specialtyOf({ amenity: 'doctors', 'healthcare:speciality': 'oncology', name: 'Dr Onco' }), null);   // hors annuaire
});

test('horaires lisibles', () => {
  assert.equal(humanHours('Mo-Fr 08:00-12:00,14:00-18:00; Sa 08:00-13:00'), 'Lun–Ven 08:00–12:00, 14:00–18:00 · Sam 08:00–13:00');
  assert.equal(humanHours('24/7'), 'Ouvert 24 h/24, 7 j/7');
  assert.equal(humanHours(null), null);
});

test('fiche : pharmacie de nuit, position hors Tunisie, doublons', () => {
  const night = toRecord({ type: 'node', id: 1, lat: 36.8, lon: 10.18, tags: { amenity: 'pharmacy', name: 'Pharmacie de Nuit Sifaoui' } });
  assert.equal(night.open_24h, true);
  assert.equal(night.osm, 'node/1');
  const evening = toRecord({ type: 'node', id: 2, lat: 36.8, lon: 10.18, tags: { amenity: 'pharmacy', opening_hours: 'Mo-Su 20:00-08:00' } });
  assert.equal(evening.open_24h, true);
  assert.equal(toRecord({ type: 'node', id: 3, lat: 48.85, lon: 2.35, tags: { amenity: 'pharmacy' } }), null);   // Paris
  const way = { type: 'way', id: 4, center: { lat: 35.8, lon: 10.6 }, tags: { amenity: 'hospital', name: 'CHU Sahloul', emergency: 'yes' } };
  const snap = buildSnapshot({ elements: [way, way] });
  assert.equal(snap.count, 1);
  assert.equal(snap.items[0].emergency, true);
  assert.equal(snap.items[0].is_public, true);
});
