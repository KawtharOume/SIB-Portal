/**
 * Server-side copies of the checks NetSuite's own client scripts make on
 * the SIB forms (A5). The portal never runs those client scripts, so
 * anything they would have stopped in the NetSuite UI is stopped here
 * instead, before a record is saved.
 *
 *  - Lead duplicates: same name, NIC/passport, BRN, email or mobile as an
 *    existing customer/lead/prospect (NetSuite's duplicate detection runs in
 *    the UI only). The portal shows the matches and asks before saving.
 *  - Risk assessment: every risk line must be scored before it is approved
 *    (itbs_cs_get_assessment_line.js saveRecord).
 *  - Endorsement: difference = new sum insured - current sum insured, per
 *    vehicle line and in total (_itbs_set_difference_endorsement.js).
 *  - Specification slip: an insurer must be chosen before it is marked Won
 *    or sent to placing (the Create Placing Order button reads it).
 *  - Credit memo: under MRA e-invoicing a credit memo may be applied to one
 *    invoice only (itbs_cs_cm_validation.js) - the portal does not create
 *    credit memos, so this is exposed for when it does.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/log'], (query, log) => {

  const clean = v => String(v === undefined || v === null ? '' : v).trim();

  /**
   * Existing customers/leads/prospects (subsidiary 11) that look like the
   * lead being created.
   * @param {Object} payload createLead payload ({isPerson, values})
   * @returns {Array<{id, name, stage, match}>}
   */
  function leadDuplicates(payload) {
    const v = (payload && payload.values) || {};
    const checks = [];
    const name = payload && payload.isPerson
      ? [clean(v.firstname), clean(v.lastname)].filter(Boolean).join(' ')
      : clean(v.companyname);
    if (name) checks.push(['UPPER(NVL(c.altname, c.companyname)) = ?', name.toUpperCase(), 'Same name']);
    if (clean(v.custentity_itbs_customer_nic_passport_id)) checks.push(['UPPER(c.custentity_itbs_customer_nic_passport_id) = ?', clean(v.custentity_itbs_customer_nic_passport_id).toUpperCase(), 'Same NIC / passport']);
    if (clean(v.custentity_itbs_brn_number)) checks.push(['UPPER(c.custentity_itbs_brn_number) = ?', clean(v.custentity_itbs_brn_number).toUpperCase(), 'Same BRN']);
    if (clean(v.email)) checks.push(['UPPER(c.email) = ?', clean(v.email).toUpperCase(), 'Same email']);
    const mobile = clean(v.mobilephone).replace(/\D/g, '');
    if (mobile.length >= 7) checks.push(["REGEXP_REPLACE(NVL(c.mobilephone, c.phone), '[^0-9]', '') LIKE ?", '%' + mobile.slice(-7), 'Same mobile']);
    const found = {};
    checks.forEach(([cond, param, why]) => {
      try {
        query.runSuiteQL({
          query: `SELECT * FROM (SELECT c.id, NVL(c.altname, c.entityid) AS name, c.entityid, c.stage
                   FROM customer c WHERE c.subsidiary = 11 AND c.isinactive = 'F' AND ${cond}) WHERE ROWNUM <= 5`,
          params: [param]
        }).asMappedResults().forEach(r => {
          const key = String(r.id);
          if (!found[key]) {
            const prefix = r.stage === 'LEAD' ? 'LEAD/SIB/' : r.stage === 'PROSPECT' ? 'PRO/SIB/' : r.stage === 'CUSTOMER' ? 'CUS/SIB/' : '';
            found[key] = { id: prefix + r.entityid, name: r.name, stage: r.stage, match: [] };
          }
          found[key].match.push(why);
        });
      } catch (err) {
        log.error({ title: 'portal_validation.leadDuplicates check failed: ' + why, details: err });
      }
    });
    return Object.keys(found).map(k => Object.assign(found[k], { match: found[k].match.join(', ') }));
  }

  /**
   * Risk assessment lines that still have no score.
   * @param {Record} rec loaded customrecord_itbs_ins_risk_assessment
   * @returns {string[]} the unscored risks (empty when all are scored)
   */
  function unscoredRiskLines(rec) {
    const sub = 'recmachcustrecord_itbs_ins_risk_assessmet_par';
    const missing = [];
    const n = rec.getLineCount({ sublistId: sub });
    if (n < 1) return ['(no risk lines - pick a risk profile in NetSuite first)'];
    for (let i = 0; i < n; i++) {
      const score = rec.getSublistValue({ sublistId: sub, fieldId: 'custrecord_itbs_ins_risk_assmt_scoring', line: i });
      if (score === '' || score === null || score === undefined) {
        missing.push(rec.getSublistText({ sublistId: sub, fieldId: 'custrecord_itbs_ins_risk_assmnt_risks', line: i }) || ('line ' + (i + 1)));
      }
    }
    return missing;
  }

  /**
   * Endorsement differences recomputed the way the client script does.
   * @param {Array<{current:number, next:number, stored:number}>} lines
   * @returns {{lines: Array<{difference:number, mismatch:boolean}>, total:number}}
   */
  function endorsementDifference(lines) {
    let total = 0;
    const out = (lines || []).map(l => {
      const d = (Number(l.next) || 0) - (Number(l.current) || 0);
      total += d;
      return { difference: d, mismatch: l.stored !== null && l.stored !== undefined && l.stored !== '' && Math.abs(Number(l.stored) - d) > 0.005 };
    });
    return { lines: out, total };
  }

  /** A specification slip needs an insurer before Won / placing. */
  function requireInsurer(insurerId, slipNo) {
    if (!clean(insurerId)) throw new Error('Choose the insurer on specification slip ' + (slipNo || '') + ' first - placing goes to that insurer.');
  }

  /** MRA e-invoicing: a credit memo can be applied to one invoice only. */
  function creditMemoSingleInvoice(appliedCount) {
    if (Number(appliedCount) !== 1) throw new Error('As per MRA E-Invoicing, credit memo can be applied to one invoice only.');
  }

  return { leadDuplicates, unscoredRiskLines, endorsementDifference, requireInsurer, creditMemoSingleInvoice };
});
