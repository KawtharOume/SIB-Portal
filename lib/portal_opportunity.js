/**
 * Opportunity edit for the portal: the editable fields' current values
 * (as ids, for the dropdowns) and their option lists, and the save.
 * The opportunity is always looked up by its number here, never by an
 * internal id from the browser.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  // portal key -> opportunity field. kind drives conversion on save.
  const FIELDS = {
    status:      { id: 'entitystatus',                   kind: 'select', list: 'status' },
    probability: { id: 'probability',                    kind: 'percent' },
    expClose:    { id: 'expectedclosedate',              kind: 'date' },
    policyClass: { id: 'custbody_itbs_ins_policy_class', kind: 'select', list: 'policyClass' },
    dept:        { id: 'department',                     kind: 'select', list: 'dept' },
    location:    { id: 'location',                       kind: 'select', list: 'location' },
    rep:         { id: 'salesrep',                       kind: 'select', list: 'rep' }
  };

  const LISTS = {
    // Opportunity statuses are the PROSPECT/CUSTOMER entity statuses; each
    // carries its default probability, which the portal fills on change.
    status: "SELECT key AS id, name, probability FROM entitystatus WHERE inactive = 'F' AND entitytype IN ('PROSPECT', 'CUSTOMER') ORDER BY name",
    policyClass: "SELECT id, fullname AS name FROM classification WHERE isinactive = 'F' ORDER BY fullname",
    dept: "SELECT id, fullname AS name FROM department WHERE isinactive = 'F' ORDER BY fullname",
    location: "SELECT id, fullname AS name FROM location WHERE isinactive = 'F' ORDER BY fullname",
    rep: "SELECT id, entityid AS name FROM employee WHERE issalesrep = 'T' AND isinactive = 'F' ORDER BY entityid"
  };

  function run(sql, params) {
    return query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  }

  function findOpportunity(tranid) {
    const rows = run(
      "SELECT id, entitystatus, probability, TO_CHAR(expectedclosedate, 'YYYY-MM-DD') AS expclose," +
      ' custbody_itbs_ins_policy_class AS policyclass, department, location, salesrep' +
      ' FROM opportunity WHERE tranid = ?', [String(tranid)]);
    return rows.length ? rows[0] : null;
  }

  const str = v => (v === null || v === undefined ? '' : String(v));

  function editData(tranid) {
    const o = findOpportunity(tranid);
    if (!o) throw new Error('Opportunity ' + tranid + ' was not found.');
    const lists = {};
    Object.keys(LISTS).forEach(k => {
      try {
        lists[k] = run(LISTS[k]).map(r => {
          const opt = { id: String(r.id), name: r.name };
          if (r.probability !== undefined && r.probability !== null) opt.probability = String(r.probability);
          return opt;
        });
      } catch (err) {
        log.error({ title: 'portal_opportunity list failed: ' + k, details: err });
        lists[k] = [];
      }
    });
    return {
      values: {
        status: str(o.entitystatus),
        probability: o.probability === null || o.probability === undefined ? '' : String(Math.round(Number(o.probability) * 1000) / 10),
        expClose: str(o.expclose),
        policyClass: str(o.policyclass),
        dept: str(o.department),
        location: str(o.location),
        rep: str(o.salesrep)
      },
      lists: lists
    };
  }

  function convert(f, v) {
    if (v === null || v === undefined || v === '') return null;
    if (f.kind === 'percent') {
      const n = Number(String(v).replace('%', ''));
      if (isNaN(n) || n < 0 || n > 100) throw new Error('Probability must be between 0 and 100.');
      return n;
    }
    if (f.kind === 'date') {
      const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) throw new Error('"' + v + '" is not a date.');
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    return String(v);
  }

  function update(tranid, values) {
    const o = findOpportunity(tranid);
    if (!o) throw new Error('Opportunity ' + tranid + ' was not found.');
    if (!values || !values.status) throw new Error('Status is required.');
    if (!values.expClose) throw new Error('Expected close is required.');
    const rec = record.load({ type: record.Type.OPPORTUNITY, id: o.id });
    Object.keys(FIELDS).forEach(k => {
      if (!(k in values)) return;
      const v = convert(FIELDS[k], values[k]);
      if (v !== null) rec.setValue({ fieldId: FIELDS[k].id, value: v });
    });
    rec.save({ ignoreMandatoryFields: false });
    return { id: o.id };
  }

  /** Option lists for the opportunity list's filter bar (same lists as the edit dropdowns). */
  function filterOptions() {
    const out = {};
    ['status', 'rep', 'dept', 'policyClass'].forEach(k => {
      try { out[k] = run(LISTS[k]).map(r => ({ id: String(r.id), name: r.name })); }
      catch (err) { log.error({ title: 'portal_opportunity filter list failed: ' + k, details: err }); out[k] = []; }
    });
    return out;
  }

  return { editData, update, filterOptions };
});
