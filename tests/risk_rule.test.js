const test = require('node:test');
const assert = require('node:assert');
const load = require('./amd');

const perms = { can: (p, right) => !!p[right] };
const actions = load('lib/portal_actions.js', { portal_perms: perms });
const row = o => Object.assign({ id: 'CRA-1', nsid: 1, status: 'Pending Approval', nextApproverId: 5 }, o);
const me = id => ({ userId: id, approveCra: true });
const keys = (r, p) => actions.available('cra', r, p).actions.map(a => a.key);

test('offers approve and reject only to the next approver', () => {
  assert.deepStrictEqual(keys(row(), me(5)), ['approveCra', 'rejectCra']);
  assert.deepStrictEqual(keys(row(), me(6)), []);
  assert.deepStrictEqual(keys(row({ nextApproverId: 0 }), me(0)), []);
});
test('refuses run from another user', () => {
  assert.throws(() => actions.run('cra', row(), 'approveCra', {}, me(6), {}), /not available/);
});
test('refuses a decided assessment', () => {
  assert.throws(() => actions.run('cra', row({ status: 'Approved' }), 'approveCra', {}, me(5), {}), /not available/);
});
