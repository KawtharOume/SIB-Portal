/**
 * Live list data for the portal's data Suitelet - leads, prospects,
 * opportunities and quotations pulled straight from NetSuite on every
 * request (no anonymisation: this serves real, authenticated SIB staff
 * doing real client work, unlike the one-time anonymised snapshot baked
 * into portal.html for the design/demo phase).
 *
 * SQL aliases are plain lowercase on purpose - double-quoted camelCase
 * aliases were tested and came back lowercased anyway by this account's
 * query layer, so the camelCase shape portal.html actually needs
 * (F[type] in portal.html, e.g. "policyClass"/"expClose") is built here in
 * JS instead of trusted to SQL alias casing.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/log'], (query, log) => {

  const MAX_PAGE_SIZE = 100;
  const DEFAULT_PAGE_SIZE = 25;

  /**
   * Oracle-style "page N of size S" over an already-ordered query, without
   * a separate COUNT(*) round trip: fetch one row past the page and let
   * the caller treat its presence as "there's a next page" (see
   * listResource below) rather than paying for an exact total on every
   * one of these (leads/opportunities run into the thousands of rows).
   */
  function paginate(innerSql, page, pageSize) {
    const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Number(pageSize) || DEFAULT_PAGE_SIZE));
    const pg = Math.max(1, Number(page) || 1);
    const hi = pg * size + 1; // +1: the "is there a next page" probe row
    const lo = (pg - 1) * size;
    return 'SELECT * FROM (SELECT inner_q.*, ROWNUM rnum FROM (' + innerSql + ') inner_q ' +
      'WHERE ROWNUM <= ' + hi + ') WHERE rnum > ' + lo;
  }

  // Each entry: the SQL (lowercase aliases, already ordered) + a shape(row)
  // mapping it to the exact camelCase object portal.html's F[type] expects.
  const RESOURCES = {
    // Leads and prospects are both the 'customer' entity record, told
    // apart by stage. There's no real "insurance line" or "readiness"
    // field populated at this stage of the pipeline (salesreadiness is
    // always empty on this account's real lead records) - left as '-'
    // rather than guessed.
    leads: {
      sql: `
        SELECT
          'LEAD/SIB/' || entityid AS id,
          NVL(altname, entityid) AS name,
          CASE WHEN isperson = 'T' THEN 'Individual' ELSE 'Company' END AS etype,
          NVL(BUILTIN.DF(entitystatus), '-') AS status,
          NVL(BUILTIN.DF(salesrep), '-') AS rep,
          NVL(BUILTIN.DF(salesreadiness), '-') AS readiness,
          datecreated AS created,
          NVL(mobilephone, phone) AS mobile,
          email,
          NVL(custentity_itbs_customer_nic_passport_id, '-') AS nic,
          NVL(BUILTIN.DF(custentity_itbs_nationality), '-') AS nationality,
          NVL(BUILTIN.DF(custentity_itbs_ins_occupation), '-') AS occupation
        FROM customer
        WHERE stage = 'LEAD' AND isinactive = 'F'
        ORDER BY datecreated DESC
      `,
      shape: r => ({
        id: r.id, name: r.name, type: r.etype, status: r.status, line: '-',
        rep: r.rep, readiness: r.readiness, created: r.created,
        mobile: r.mobile || '-', email: r.email || '-',
        nic: r.nic, nationality: r.nationality, occupation: r.occupation
      })
    },

    prospects: {
      sql: `
        SELECT
          'PRO/SIB/' || entityid AS id,
          NVL(altname, entityid) AS name,
          NVL(BUILTIN.DF(entitystatus), '-') AS status,
          CASE WHEN isperson = 'T' THEN 'Individual' ELSE 'Company' END AS etype,
          datecreated AS created
        FROM customer
        WHERE stage = 'PROSPECT' AND isinactive = 'F'
        ORDER BY datecreated DESC
      `,
      shape: r => ({
        id: r.id, name: r.name, status: r.status, type: r.etype,
        address: '-', dsu: '-', cif: 'Pending', created: r.created
      })
    },

    opportunities: {
      sql: `
        SELECT
          tranid AS id,
          NVL(BUILTIN.DF(entity), '-') AS name,
          NVL(BUILTIN.DF(custbody_itbs_ins_policy_class), '-') AS policyclass,
          NVL(BUILTIN.DF(custbody_itbs_ins_type_motor_non_motor), '-') AS etype,
          NVL(BUILTIN.DF(entitystatus), '-') AS status,
          COALESCE(
            NULLIF(total, 0),
            (SELECT est.total FROM transaction est
               WHERE est.custbody_itbs_ins_pls_opportunity = opportunity.id AND ROWNUM = 1),
            0
          ) AS amount,
          probability * 100 AS probability,
          expectedclosedate AS expclose,
          NVL(BUILTIN.DF(department), '-') AS dept,
          NVL(BUILTIN.DF(location), '-') AS location,
          NVL(BUILTIN.DF(salesrep), '-') AS rep
        FROM opportunity
        WHERE voided = 'F' /*FILTERS*/
        ORDER BY createddate DESC
      `,
      shape: r => ({
        id: r.id, name: r.name, policyClass: r.policyclass, type: r.etype,
        status: r.status, amount: Number(r.amount) || 0,
        probability: Number(r.probability) || 0, expClose: r.expclose,
        lead: '', dept: r.dept, location: r.location, rep: r.rep
      })
    },

    // subtotal/tax: NetSuite's own total already includes tax, and there's
    // no separate raw "subtotal" system column - pre-tax subtotal is
    // total - taxtotal (portal.html's cells() adds them back together for
    // display, so this must round-trip to the same total).
    quotations: {
      sql: `
        SELECT
          tranid AS id,
          NVL(BUILTIN.DF(entity), '-') AS name,
          NVL(BUILTIN.DF(custbody_itbs_ins_policy_class), '-') AS policyclass,
          NVL(BUILTIN.DF(custbody_itbs_ins_type_motor_non_motor), '-') AS etype,
          NVL(BUILTIN.DF(entitystatus), '-') AS status,
          (total - taxtotal) AS subtotal,
          taxtotal AS tax,
          NVL((SELECT sp.tranid FROM transaction sp WHERE sp.id = estimate.custbody_itbs_ins_specification_slip), '-') AS spec,
          NVL((SELECT op.tranid FROM transaction op WHERE op.id = estimate.custbody_itbs_ins_pls_opportunity), '-') AS opportunity,
          createddate AS created
        FROM estimate
        WHERE voided = 'F'
        ORDER BY createddate DESC
      `,
      shape: r => ({
        id: r.id, name: r.name, policyClass: r.policyclass, type: r.etype,
        status: r.status, stage: 'Processed',
        subtotal: Number(r.subtotal) || 0, tax: Number(r.tax) || 0,
        spec: r.spec, opportunity: r.opportunity, created: r.created
      })
    }
  };

  /**
   * @param {string} resource one of 'leads'|'prospects'|'opportunities'|'quotations'
   * @param {number} [page] 1-based
   * @param {number} [pageSize]
   * @returns {{rows: Array<Object>, hasMore: boolean}|null} rows shaped for
   *   portal.html (at most pageSize of them), and whether a next page
   *   exists - or null if the resource isn't wired here
   */
  /**
   * Opportunity list filters from the portal's filter bar. Every value goes
   * in as a bind parameter; ids are checked to be numbers, dates to be
   * YYYY-MM-DD, so nothing from the browser is pasted into the SQL.
   * @returns {{where: string, params: Array}}
   */
  function opportunityFilters(f) {
    const where = [], params = [];
    if (!f) return { where: '', params: params };
    const id = v => /^\d+$/.test(String(v || '')) ? Number(v) : null;
    const day = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
    if (f.line === 'Motor' || f.line === 'Non-Motor') {
      where.push('BUILTIN.DF(custbody_itbs_ins_type_motor_non_motor) = ?'); params.push(f.line);
    }
    [['status', 'entitystatus'], ['rep', 'salesrep'], ['dept', 'department'], ['policyClass', 'custbody_itbs_ins_policy_class']]
      .forEach(([k, col]) => { const v = id(f[k]); if (v !== null) { where.push(col + ' = ?'); params.push(v); } });
    const q = String(f.q || '').trim().toUpperCase().slice(0, 60);
    if (q) {
      where.push('(UPPER(tranid) LIKE ? OR UPPER(BUILTIN.DF(entity)) LIKE ?)');
      params.push('%' + q + '%', '%' + q + '%');
    }
    if (day(f.from)) { where.push("expectedclosedate >= TO_DATE(?, 'YYYY-MM-DD')"); params.push(day(f.from)); }
    if (day(f.to)) { where.push("expectedclosedate <= TO_DATE(?, 'YYYY-MM-DD')"); params.push(day(f.to)); }
    return { where: where.length ? 'AND ' + where.join(' AND ') : '', params: params };
  }

  function listResource(resource, page, pageSize, filters) {
    const def = RESOURCES[resource];
    if (!def) return null;
    const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Number(pageSize) || DEFAULT_PAGE_SIZE));
    try {
      const flt = resource === 'opportunities' ? opportunityFilters(filters) : { where: '', params: [] };
      const sql = def.sql.replace('/*FILTERS*/', flt.where);
      const rows = query.runSuiteQL({ query: paginate(sql, page, size), params: flt.params }).asMappedResults();
      const hasMore = rows.length > size;
      return { rows: rows.slice(0, size).map(def.shape), hasMore };
    } catch (err) {
      log.error({ title: 'portal_data.listResource failed: ' + resource, details: err });
      throw err;
    }
  }

  /**
   * One record of a resource, by the same id the portal shows (e.g. an
   * estimate's tranid) - for opening a record that isn't on the list page
   * currently loaded (a link from another record).
   * @returns {Object|null} shaped like listResource rows
   */
  function getResource(resource, id) {
    const def = RESOURCES[resource];
    if (!def || !id) return null;
    try {
      const rows = query.runSuiteQL({
        query: 'SELECT * FROM (' + def.sql.replace('/*FILTERS*/', '') + ') one_q WHERE one_q.id = ?',
        params: [String(id)]
      }).asMappedResults();
      return rows.length ? def.shape(rows[0]) : null;
    } catch (err) {
      log.error({ title: 'portal_data.getResource failed: ' + resource, details: err });
      throw err;
    }
  }

  return { listResource, getResource };
});
