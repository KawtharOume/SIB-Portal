const test = require('node:test');
const assert = require('node:assert');
const load = require('./amd');

function fakeBill() {
  const lines = [{ item_display: 'Premium Control - AP', description: 'Premium Control', quantity: 1, rate: 20624, amount: 20624, taxcode_display: 'VAT 0%' }];
  const body = { tranid: '', memo: 'PERIOD', entity: 'New India', custbody_itbs_ins_customer_insured: 'Client', subsidiary: 'SIB', currency: 'MUR' };
  let line = -1;
  const bill = {
    body, lines, saved: 0,
    getValue: o => body[o.fieldId], getText: o => String(body[o.fieldId] || ''),
    setValue: o => { body[o.fieldId] = o.value; },
    getLineCount: () => lines.length,
    getSublistValue: o => lines[o.line][o.fieldId],
    getSublistText: o => lines[o.line][o.fieldId + '_display'] || '',
    selectLine: o => { line = o.line; },
    setCurrentSublistValue: o => { lines[line][o.fieldId] = o.value; },
    commitLine: () => {},
    save: () => { bill.saved++; return 99; }
  };
  return bill;
}
let bill;
const record = { Type: { PURCHASE_ORDER: 'po', VENDOR_BILL: 'vb' }, transform: () => bill };
let poCustomer = { id: 25974, name: '3551 DOOBAREE Dharamraj' };
const query = { runSuiteQL: o => ({ asMappedResults: () => (/custbody_itbs_ins_customer_insured/.test(o.query) ? [poCustomer] : [{ tranid: 'DN-1' }]) }) };
const perms = { can: (p, right) => !!p[right] };
const actions = load('lib/portal_actions.js', { 'N/record': record, 'N/query': query, portal_perms: perms });
const row = o => Object.assign({ id: 'PO/1', nsid: 1, status: 'Pending Bill' }, o);
const p = { create: true };
const input = o => Object.assign({ debitNote: 'DN-1', policyNo: 'POL-1', date: '2026-12-17', dueDate: '2026-12-31', memo: 'M', rates: ['100.5'] }, o);
const save = (r, i) => actions.run('placing', r, 'createVendorBill', i, p, {});

test('draft reads the placing without saving', () => {
  bill = fakeBill();
  const d = actions.billDraft(row(), p);
  assert.strictEqual(d.lines[0].item, 'Premium Control - AP');
  assert.strictEqual(d.lines[0].rate, 20624);
  assert.strictEqual(d.vendor, 'New India');
  assert.strictEqual(bill.saved, 0);
});
test('draft and save refuse a placing that is not approved', () => {
  bill = fakeBill();
  assert.throws(() => actions.billDraft(row({ status: 'Pending Supervisor Approval' }), p), /approved/);
  assert.throws(() => save(row({ status: 'Fully Billed' }), input()), /not available/);
  assert.strictEqual(bill.saved, 0);
});
test('save writes the entered numbers, dates and rates', () => {
  bill = fakeBill();
  save(row(), input());
  assert.strictEqual(bill.body.tranid, 'DN-1');
  assert.strictEqual(bill.body.custbody_itbs_sib_reference_debit_no, 'POL-1');
  assert.strictEqual(bill.body.trandate.getDate(), 17);
  assert.strictEqual(bill.lines[0].rate, 100.5);
  assert.strictEqual(bill.saved, 1);
});
test('save refuses missing numbers and bad rates', () => {
  for (const bad of [{ debitNote: ' ' }, { policyNo: '' }, { rates: ['abc'] }, { rates: [''] }, { rates: ['-1'] }, { date: '' }]) {
    bill = fakeBill();
    assert.throws(() => save(row(), input(bad)));
    assert.strictEqual(bill.saved, 0);
  }
});

test('customer comes from the placing order when the transform leaves it empty', () => {
  bill = fakeBill();
  bill.body.custbody_itbs_ins_customer_insured = '';
  assert.strictEqual(actions.billDraft(row(), p).customer, '3551 DOOBAREE Dharamraj');
  save(row(), input());
  assert.strictEqual(bill.body.custbody_itbs_ins_customer_insured, 25974);
});
