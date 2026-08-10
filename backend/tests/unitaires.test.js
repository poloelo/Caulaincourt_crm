import test from 'node:test';
import assert from 'node:assert/strict';
import { ajouterMois, estDateIso, diffJours } from '../src/utils/dates.js';
import { parseCsv, parsePrix } from '../src/utils/csv.js';

test('ajouterMois — cas simple', () => {
  assert.equal(ajouterMois('2026-01-15', 3), '2026-04-15');
  assert.equal(ajouterMois('2026-08-10', 6), '2027-02-10');
});

test('ajouterMois — le jour est ramené au dernier jour du mois cible', () => {
  // 31 janvier + 1 mois doit donner fin février, pas le 2 ou 3 mars.
  assert.equal(ajouterMois('2026-01-31', 1), '2026-02-28');
  assert.equal(ajouterMois('2024-01-31', 1), '2024-02-29'); // année bissextile
  assert.equal(ajouterMois('2026-03-31', 1), '2026-04-30');
});

test('ajouterMois — franchissement d’année et délais longs', () => {
  assert.equal(ajouterMois('2026-11-10', 3), '2027-02-10');
  assert.equal(ajouterMois('2026-11-10', 24), '2028-11-10');
});

test('estDateIso rejette les dates invalides', () => {
  assert.ok(estDateIso('2026-02-28'));
  assert.ok(!estDateIso('2026-02-30'));
  assert.ok(!estDateIso('10/08/2026'));
  assert.ok(!estDateIso(''));
  assert.ok(!estDateIso(null));
});

test('diffJours', () => {
  assert.equal(diffJours('2026-08-10', '2026-08-20'), 10);
  assert.equal(diffJours('2026-08-20', '2026-08-10'), -10);
});

test('parseCsv gère les guillemets échappés et les virgules internes', () => {
  const lignes = parseCsv([
    'collection,modele,prix',
    'Dressed Shoes,"One cut 1827 ""N""",680 €',
    'Boots,"Guilty, edition",595 € – 640 €',
  ].join('\n'));

  assert.equal(lignes.length, 2);
  assert.equal(lignes[0].modele, 'One cut 1827 "N"');
  assert.equal(lignes[1].modele, 'Guilty, edition');
});

test('parsePrix — valeur unique, fourchette et absence de prix', () => {
  assert.deepEqual(parsePrix('390 €'), { min: 390, max: 390 });
  assert.deepEqual(parsePrix('595 € – 640 €'), { min: 595, max: 640 });
  assert.deepEqual(parsePrix(''), { min: null, max: null });
  assert.deepEqual(parsePrix(null), { min: null, max: null });
});
