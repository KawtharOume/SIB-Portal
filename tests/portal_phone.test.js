const test = require('node:test');
const assert = require('node:assert');
const load = require('./amd');

const phone = load('lib/portal_phone.js', {});
const ok = (v, iso) => phone.check(v, iso);

test('Mauritius: the number alone or with +230', () => {
  assert.deepStrictEqual(ok('57574356', 'MU'), { ok: true, value: '+23057574356' });
  assert.deepStrictEqual(ok('+23056789876', 'MU'), { ok: true, value: '+23056789876' });
  assert.deepStrictEqual(ok('+230 5678 9876', 'MU'), { ok: true, value: '+23056789876' });
  assert.deepStrictEqual(ok('208 1234', 'MU'), { ok: true, value: '+2302081234' });   // 7-digit landline
  assert.deepStrictEqual(ok('0023057574356', 'MU'), { ok: true, value: '+23057574356' });
});

test('Mauritius: wrong length or another country is refused', () => {
  assert.strictEqual(ok('5757435', 'MU').ok, true);       // 7 digits: a landline length
  assert.strictEqual(ok('575743561', 'MU').ok, false);    // 9 digits
  assert.strictEqual(ok('+2305757435612', 'MU').ok, false);
  assert.strictEqual(ok('+33612345678', 'MU').ok, false); // a French number on a Mauritius lead
  assert.strictEqual(ok('57a74356', 'MU').ok, false);
  assert.match(ok('123', 'MU').error, /Mauritius/);
  assert.match(ok('123', 'MU').error, /\+230/);
});

test('countries with a trunk 0: national with or without it, or international', () => {
  assert.deepStrictEqual(ok('06 12 34 56 78', 'FR'), { ok: true, value: '+33612345678' });
  assert.deepStrictEqual(ok('612345678', 'FR'), { ok: true, value: '+33612345678' });
  assert.deepStrictEqual(ok('+33 6 12 34 56 78', 'FR'), { ok: true, value: '+33612345678' });
  assert.deepStrictEqual(ok('07911 123456', 'GB'), { ok: true, value: '+447911123456' });
  assert.deepStrictEqual(ok('082 123 4567', 'ZA'), { ok: true, value: '+27821234567' });
  assert.deepStrictEqual(ok('0692 12 34 56', 'RE'), { ok: true, value: '+262692123456' });
  assert.strictEqual(ok('+33 12345', 'FR').ok, false);
});

test('empty is fine (required is checked elsewhere); unknown country falls back to Mauritius', () => {
  assert.deepStrictEqual(ok('', 'MU'), { ok: true, value: '' });
  assert.deepStrictEqual(ok('57574356', ''), { ok: true, value: '+23057574356' });
});

test('country lookups by name and code', () => {
  assert.strictEqual(phone.isoFor('Mauritius'), 'MU');
  assert.strictEqual(phone.isoFor('mu'), 'MU');
  assert.strictEqual(phone.isoFor('Other'), '');
  assert.strictEqual(phone.nameFor('FR'), 'France');
  assert.ok(phone.countries().length > 150);
  assert.ok(phone.countries().every(c => /^[A-Z]{2}$/.test(c.iso) && /^\d{1,3}$/.test(c.dial)));
});
