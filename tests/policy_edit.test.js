const test = require('node:test');
const assert = require('node:assert');
const load = require('./amd');

// A saved Motor policy as NetSuite's record API would return it.
const body = { customform: 288, entity: 18542, custbody_itbs_ins_business_type: 1, transtatus: 'A', trandate: new Date(2026, 11, 1), memo: 'old memo',
  location: 2, subsidiary: 11, custbody_itbs_ins_opportunity_vehicle: 77, custbody_itbs_ins_pls_insurer: 5, custbody_itbs_ins_pls_insurance_plan_c: 6,
  custbody_itbs_ins_policy_class: 7, custbody_itbs_ins_renew_flag: 1, custbody_itbs_policy_num: 'POL-9', custbody_itbs_sib_quotation_ref: 900,
  custbody_itbs_ins_plan_add_ons: [1, 3], custbody_itbs_ins_fleet: false, custbody_itbs_ins_insured_value: 50000 };
const text = { entity: '668 AH CHUEN Mark Cedric', custbody_itbs_ins_pls_insurer: 'Eagle' };
let rec, saved, lines;
const mkRec = () => ({
  vals: Object.assign({}, body), removed: 0, added: [], saves: 0,
  getValue: o => (o.fieldId in rec.vals ? rec.vals[o.fieldId] : ''), getText: o => text[o.fieldId] || '',
  setValue: o => { rec.vals[o.fieldId] = o.value; },
  getField: () => ({ getSelectOptions: () => [] }),
  getLineCount: () => lines.length - rec.removed,
  getSublistValue: o => lines[o.line][o.fieldId], getSublistText: o => lines[o.line][o.fieldId + '_t'] || '',
  removeLine: () => { rec.removed++; }, selectNewLine: () => { rec.cur = {}; },
  setCurrentSublistValue: o => { rec.cur[o.fieldId] = o.value; }, commitLine: () => { rec.added.push(rec.cur); },
  save: () => { rec.saves++; return 123; }
});
const record = { Type: { ESTIMATE: 'estimate' }, create: () => { throw new Error('must not create'); }, load: o => { saved = o; return rec; } };
const query = { runSuiteQL: o => ({ asMappedResults: () => {
  if (/FROM transaction t JOIN transactionline/.test(o.query) && /recordtype/.test(o.query) && /t.tranid = \?/.test(o.query) && !/t.type = \?/.test(o.query)) return [{ id: 123 }];
  if (/FROM customer WHERE id/.test(o.query)) return [{ id: 18542 }];
  if (/WHERE t.type = \? AND t.tranid/.test(o.query)) return [{ id: 900 }];
  if (/FROM customrecord_itbs_ins_vehicles/.test(o.query)) return [{ id: 77, reg: '1234AB', cust: 18542 }];
  if (/SELECT tranid FROM transaction WHERE id/.test(o.query)) return [{ tranid: 'EST/SIB/1' }];
  return [];
} }) };
const policy = load('lib/portal_policy.js', { 'N/query': query, 'N/record': record, 'N/log': { debug() {}, audit() {}, error() {} } });
const form = o => Object.assign({ businessType: '1', customer: '18542', date: '2026-12-01', subsidiary: '11', location: '2', vehicle: '77', insurer: '5', plan: '6',
  policyClass: '7', renewFlag: '1', policyNo: 'POL-9', memo: 'new memo', quote: 'EST/SIB/1', addOns: '1,3' }, o);

test('edit form is filled from the saved policy, by the New form keys', () => {
  rec = mkRec(); lines = [{ item: 10, item_t: 'Premium', description: 'P', quantity: 1, rate: 100, amount: 100, taxcode: 4 }];
  const d = policy.editData('POLICY/SIB/1');
  assert.strictEqual(d.type, 'Motor');
  assert.strictEqual(d.values.policyNo, 'POL-9');
  assert.strictEqual(d.values.date, '2026-12-01');
  assert.strictEqual(d.values.addOns, '1,3');
  assert.strictEqual(d.values.quote, 'EST/SIB/1');
  assert.strictEqual(d.names.customer, '668 AH CHUEN Mark Cedric');
  assert.strictEqual(d.lines[0].itemId, '10');
  assert.strictEqual(d.lines[0].amount, '100');
});
test('save updates the same record and never creates one', () => {
  rec = mkRec(); lines = [{ item: 10 }];
  policy.update('POLICY/SIB/1', form(), undefined, 1);
  assert.strictEqual(saved.id, 123);
  assert.strictEqual(rec.vals.memo, 'new memo');
  assert.strictEqual(rec.saves, 1);
  assert.strictEqual(rec.removed, 0, 'items are left alone when none are sent');
});
test('an emptied box is cleared on the policy', () => {
  rec = mkRec(); lines = [{ item: 10 }];
  policy.update('POLICY/SIB/1', form({ memo: '', policyNo: '' }), undefined, 1);
  assert.strictEqual(rec.vals.memo, null);
  assert.strictEqual(rec.vals.custbody_itbs_policy_num, null);
});
test('sent items replace the old ones', () => {
  rec = mkRec(); lines = [{ item: 10 }, { item: 11 }];
  policy.update('POLICY/SIB/1', form(), [{ itemId: '12', qty: '1', rate: '200', amount: '200' }], 1);
  assert.strictEqual(rec.removed, 2);
  assert.strictEqual(rec.added.length, 1);
  assert.strictEqual(rec.added[0].item, 12);
});
test('save refuses a policy with a required box emptied', () => {
  rec = mkRec(); lines = [{ item: 10 }];
  assert.throws(() => policy.update('POLICY/SIB/1', form({ insurer: '' }), undefined, 1), /Insurer/);
  assert.strictEqual(rec.saves, 0);
});
