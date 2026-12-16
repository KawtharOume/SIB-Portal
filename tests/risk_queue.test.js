const test = require('node:test');
const assert = require('node:assert');
const load = require('./amd');

let calls = [];
const rows = [{ nsid: 1, id: 'CRA-1', name: 'Acme', status: 'Pending Approval', nextapproverid: 5, score: '30' }];
const query = { runSuiteQL: o => { calls.push(o); return { asMappedResults: () => rows }; } };
const record = { load: () => ({
  getText: () => 'On-boarding', getValue: () => 'note', getLineCount: () => 1,
  getSublistText: o => o.fieldId, getSublistValue: () => 3
}) };
const data = load('lib/portal_data.js', { 'N/query': query, 'N/record': record, 'N/log': { error() {} } });

test('queue filters on pending and next approver, not record scope', () => {
  calls = [];
  const out = data.myRiskApprovals({ approveCra: true, userId: 5, scope: 'own' });
  assert.strictEqual(out[0].nextApproverId, 5);
  assert.deepStrictEqual(calls[0].params, [5]);
  assert.match(calls[0].query, /'Pending Approval'/);
  assert.doesNotMatch(calls[0].query, /salesrep|r\.owner = \?/);
});
test('no rights, no rows', () => {
  calls = [];
  assert.deepStrictEqual(data.myRiskApprovals({ approveCra: false, userId: 5 }), []);
  assert.deepStrictEqual(data.myRiskApprovals({ approveCra: true, userId: 0 }), []);
  assert.strictEqual(calls.length, 0);
});
test('review returns the lines, and refuses an id outside the queue', () => {
  const p = { approveCra: true, userId: 5 };
  assert.strictEqual(data.riskReview('CRA-1', p).lines[0].score, 'custrecord_itbs_ins_risk_assmt_scoring');
  assert.throws(() => data.riskReview('CRA-9', p), /not waiting for your approval/);
});
