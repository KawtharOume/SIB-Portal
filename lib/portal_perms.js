/**
 * Portal permissions (A7) - read from the user's SIB Portal Role record
 * (customrecord_itbs_smp_role) on every request and checked here, on the
 * server. The browser only gets a copy so it can hide buttons; every op in
 * itbs_sl_portal_data.js checks again with can() before doing anything.
 *
 * What the role record holds today (one checkbox per screen, plus approve
 * PO / view all / departments) maps to:
 *   view[type]   - the screen's checkbox
 *   create[type] - custrecord_itbs_<key>_create if that field exists on the
 *                  role record, otherwise the screen's checkbox
 *   edit[type]   - custrecord_itbs_<key>_edit, same fallback
 *   special rights (set slip won, approve CRA, issue policy, accept payment,
 *   manage roles) - their own optional checkbox, otherwise a sensible
 *   fallback (see SPECIALS). Adding those optional checkboxes to the role
 *   record in NetSuite switches them on without a code change.
 *
 * Scope (which records a user sees):
 *   'all'  - View All Transaction ticked
 *   'team' - otherwise, departments listed on the role (Team Leader)
 *   'own'  - otherwise, only records where the user is the sales rep (CSO)
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/log', './constants'], (query, log, C) => {

  // Portal screen -> the existing checkbox on the role record.
  const VIEW_FIELD = {
    leads: 'custrecord_itbs_lead',
    prospects: 'custrecord_itbs_lead',
    customers: 'custrecord_itbs_lead',
    opportunities: 'custrecord_itbs_opportunity',
    specs: 'custrecord_itbs_specification_slip',
    quotations: 'custrecord_itbs_quotation',
    cra: 'custrecord_itbs_risk_assessment',
    placing: 'custrecord_placing_order',
    bills: 'custrecord_vendor_bills',
    policies: 'custrecord_itbs_insurance_policies',
    invoices: 'custrecord_itbs_customer_invoice',
    payments: 'custrecord_itbs_payment',
    endorsements: 'custrecord_itbs_endorsement',
    claims: 'custrecord_itbs_claim'
  };

  // Optional create/edit checkboxes: custrecord_itbs_<key>_create / _edit.
  const KEY = {
    leads: 'lead', prospects: 'lead', customers: 'lead', opportunities: 'opportunity', specs: 'spec_slip',
    quotations: 'quotation', cra: 'risk_assessment', placing: 'placing_order', bills: 'vendor_bill',
    policies: 'policy', invoices: 'invoice', payments: 'payment', endorsements: 'endorsement', claims: 'claim'
  };

  // Special rights: [optional field, fallback(perms) when the field isn't there].
  const SPECIALS = {
    approvePO:     [C.CAP.APPROVE_PO, () => false],
    setSlipWon:    ['custrecord_itbs_set_slip_won', p => p.edit.specs],
    approveCra:    ['custrecord_itbs_approve_cra', p => p.edit.cra],
    issuePolicy:   ['custrecord_itbs_issue_policy', p => p.create.policies],
    acceptPayment: ['custrecord_itbs_accept_payment', p => p.create.payments],
    manageRoles:   ['custrecord_itbs_manage_roles', () => false],
    reports:       ['custrecord_itbs_reports', () => true],
    dashboard:     [C.CAP.DASHBOARD, () => true],
    viewAll:       [C.CAP.VIEW_ALL_TRAN, () => false]
  };

  const TYPES = Object.keys(VIEW_FIELD);

  function readRole(user) {
    if (!user) return null;
    const tries = [];
    // Cookie sessions carry the portal role's internal id; native sessions
    // carry the NetSuite role, matched to a portal role by name.
    if (user.nsRoleName) tries.push(['SELECT * FROM ' + C.RECORD.PORTAL_ROLE + " WHERE name = ? AND isinactive = 'F'", [String(user.nsRoleName)]]);
    // Only portal-login sessions carry a portal role id. A NetSuite session's
    // role id (Administrator is 3) is a different numbering, and matching it
    // to a portal role id gave NetSuite administrators "SIB Teamleader".
    if (!user.native && /^\d+$/.test(String(user.nsRole || ''))) tries.push(['SELECT * FROM ' + C.RECORD.PORTAL_ROLE + " WHERE id = ? AND isinactive = 'F'", [Number(user.nsRole)]]);
    for (let i = 0; i < tries.length; i++) {
      try {
        const rows = query.runSuiteQL({ query: tries[i][0], params: tries[i][1] }).asMappedResults();
        if (rows.length) return rows[0];
      } catch (err) {
        log.error({ title: 'portal_perms.readRole failed', details: err });
      }
    }
    return null;
  }

  const truthy = v => v === true || v === 'T';

  /**
   * @param {Object} user profile from portal_identity.resolveIdentity
   * @returns {{roleId, roleName, view, create, edit, approvePO, setSlipWon, approveCra,
   *   issuePolicy, acceptPayment, manageRoles, reports, dashboard, viewAll,
   *   scope: 'all'|'team'|'own', departments: number[], userId: number, found: boolean}}
   */
  // NetSuite's own Administrator role (internal id 3).
  const NS_ADMINISTRATOR = '3';

  function forUser(user) {
    // A NetSuite Administrator already sees everything in NetSuite, so the
    // portal gives full rights unless a portal role named "Administrator"
    // exists to say otherwise.
    const role = readRole(user);
    if (!role && user && user.native && String(user.nsRole) === NS_ADMINISTRATOR) return administrator(user);
    return fromRole(role, user);
  }

  function administrator(user) {
    const p = { roleId: null, roleName: (user && user.nsRoleName) || 'Administrator', found: true,
      view: {}, create: {}, edit: {} };
    TYPES.forEach(t => { p.view[t] = true; p.create[t] = true; p.edit[t] = true; });
    Object.keys(SPECIALS).forEach(k => { p[k] = true; });
    p.departments = [];
    p.scope = 'all';
    p.userId = Number(user && user.id) || 0;
    return p;
  }

  function fromRole(role, user) {
    const has = f => !!role && Object.prototype.hasOwnProperty.call(role, f);
    const val = f => has(f) && truthy(role[f]);
    const p = { roleId: role ? role.id : null, roleName: role ? role.name : (user && user.nsRoleName) || '',
      found: !!role, view: {}, create: {}, edit: {} };

    TYPES.forEach(t => {
      p.view[t] = role ? val(VIEW_FIELD[t]) : false;
      const cf = 'custrecord_itbs_' + KEY[t] + '_create', ef = 'custrecord_itbs_' + KEY[t] + '_edit';
      p.create[t] = p.view[t] && (has(cf) ? val(cf) : true);
      p.edit[t] = p.view[t] && (has(ef) ? val(ef) : true);
    });
    Object.keys(SPECIALS).forEach(k => {
      const f = SPECIALS[k][0];
      p[k] = role ? (has(f) ? val(f) : !!SPECIALS[k][1](p)) : false;
    });

    p.departments = String((role && role[C.CAP.DEPARTMENTS]) || '')
      .split(',').map(s => Number(String(s).trim())).filter(n => n > 0);
    p.scope = p.viewAll ? 'all' : (p.departments.length ? 'team' : 'own');
    p.userId = Number(user && user.id) || 0;
    return p;
  }

  /** e.g. can(p, 'view', 'placing'), can(p, 'approvePO') */
  function can(p, right, type) {
    if (!p) return false;
    if (type) return !!(p[right] && p[right][type]);
    return !!p[right];
  }

  /** Throws a clear error when the right is missing - for the Suitelet's ops. */
  function require_(p, right, type, what) {
    if (!can(p, right, type)) {
      const e = new Error('Your portal role (' + (p.roleName || 'none') + ') does not allow you to ' + (what || (right + (type ? ' ' + type : ''))) + '.');
      e.portalDenied = true;
      throw e;
    }
  }

  /** The browser's copy: just the flags, no role internals. */
  function forBrowser(p) {
    const out = { roleName: p.roleName, found: p.found, scope: p.scope, view: p.view, create: p.create, edit: p.edit };
    Object.keys(SPECIALS).forEach(k => { out[k] = p[k]; });
    return out;
  }

  /** Every active role with its rights - the Roles & permissions screen. */
  function listRoles() {
    const rows = query.runSuiteQL({ query: 'SELECT * FROM ' + C.RECORD.PORTAL_ROLE + " WHERE isinactive = 'F' ORDER BY name" }).asMappedResults();
    return rows.map(r => {
      const p = fromRole(r, { id: 0 });
      return Object.assign({ id: r.id }, forBrowser(p));
    });
  }

  return { forUser, can, require: require_, forBrowser, listRoles, TYPES, VIEW_FIELD };
});
