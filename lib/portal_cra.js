/**
 * Client Risk Assessment (CRA) for the portal: the form's lists, the
 * questions of a risk profile, and creating an assessment the way NetSuite
 * does.
 *
 * NetSuite's set-up (customrecord_itbs_ins_risk_assessment):
 *  - Mandatory: Customer, Review Type, Risk Profile (plus Assessment Date and
 *    Total Score on the form). Customer Type, Total Score, Risk Level,
 *    Interval of review and Approval Status are filled by NetSuite, not typed.
 *  - Choosing a Risk Profile loads its questions (Risk Profile Tests,
 *    customrecord_itbs_ins_risk_profile_test, in Sequence order) into the
 *    Risk Results lines - copied from the client script "ITBS | CS | Get
 *    Risk Profile Lines". Each line needs a Risk Scoring (1, 2, 3 or 50 for
 *    a PEP).
 *  - The bands come from the Risk Scoring records (customrecord_itbs_risk_scoring:
 *    min / max score, level, interval of review, KYC) for the profile. Today:
 *    Low up to 35, Medium 36-45 (review every 12 months), High 46+ (every 6).
 *  - High goes to Pending Approval; Low and Medium are approved on save, and
 *    an approved assessment ticks CRA Completed on the client.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/search', 'N/log'], (query, record, search, log) => {

  const TYPE = 'customrecord_itbs_ins_risk_assessment';
  const LINES = 'recmachcustrecord_itbs_ins_risk_assessmet_par';
  const SIB_SUBSIDIARY = 11;
  const F = {
    customer: 'custrecord_itbs_ins_risk_assmt_customer',
    custType: 'custrecord_itbs_ins_risk_assmt_cust_type',
    reviewType: 'custrecord_itbs_ins_risk_assmt_revw_type',
    date: 'custrecord_itbs_ins_risk_assmt_date',
    profile: 'custrecord_itbs_ins_risk_assmnt_profile',
    total: 'custrecord_itbs_risk_assess_totat_score',
    level: 'custrecord_itbs_risk_assess_risk_level',
    interval: 'custrecord_itbs_risk_assess_intvl_review',
    kyc: 'custrecord_itbs_risk_assess_kyc_req',
    status: 'custrecord_itbs_ins_approval_status_risk',
    nextApprover: 'custrecord_itbs_ins_next_app_risk_ass',
    rejectReason: 'custrecord_itbs_ins_reject_reason',
    note: 'custrecord_itbs_ins_risk_assessor_note',
    lineRisk: 'custrecord_itbs_ins_risk_assmnt_risks',
    lineCategory: 'custrecord_itbs_ins_risk_assmnt_fsection',
    lineScore: 'custrecord_itbs_ins_risk_assmt_scoring'
  };
  // NetSuite's approval status list (shared): 1 Pending Approval, 2 Approved, 3 Rejected.
  const STATUS = { PENDING: 1, APPROVED: 2, REJECTED: 3 };
  const CRA_DONE = 'custentityitbs_ins_cra_completed';
  const NOTE = 'Lowest Risk-1\nHighest Risk – 3\nIf customer is PEP use score 50';
  // Used only if the Risk Scoring records can't be read: the bands every saved CRA follows.
  const FALLBACK_BANDS = [
    { min: 0, max: 35, level: 'Low', interval: '', kyc: '' },
    { min: 36, max: 45, level: 'Medium', interval: '12', kyc: '' },
    { min: 46, max: 99999, level: 'High', interval: '6', kyc: '' }
  ];

  const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  const str = v => (v === null || v === undefined ? '' : String(v));
  const idOf = v => (/^\d+$/.test(str(v).trim()) ? Number(v) : null);
  const tryRun = (what, fn, dflt) => { try { return fn(); } catch (e) { log.error({ title: 'portal_cra ' + what, details: e }); return dflt; } };

  /** The score list: id -> the number it stands for ("50" -> 50). */
  function scores() {
    return run('SELECT id, name FROM customlist_itbs_ins_risk_score WHERE isinactive = \'F\' ORDER BY id')
      .map(r => ({ id: String(r.id), name: str(r.name), value: Number(r.name) || 0 }));
  }

  /** Score bands for a risk profile, lowest first. */
  function bands(profileId) {
    const rows = tryRun('bands', () => run(
      'SELECT custrecord_itbs_min_risk_score AS mn, custrecord_itbs_max_risk_score AS mx, custrecord_itbs_risk_level AS lvl,' +
      ' custrecord_itbs_interval_of_review AS intv, custrecord_itbs_kyc_required AS kyc' +
      ' FROM customrecord_itbs_risk_scoring WHERE isinactive = \'F\'' + (profileId ? ' AND custrecord_itbs_ins_score_risk_type = ?' : '') +
      ' ORDER BY custrecord_itbs_min_risk_score', profileId ? [Number(profileId)] : []), []);
    const out = rows.filter(r => r.lvl).map(r => ({
      min: r.mn === null || r.mn === undefined ? 0 : Number(r.mn),
      max: r.mx === null || r.mx === undefined ? 99999 : Number(r.mx),
      level: str(r.lvl), interval: str(r.intv), kyc: str(r.kyc)
    }));
    return out.length ? out : FALLBACK_BANDS;
  }

  function bandFor(list, total) {
    for (let i = 0; i < list.length; i++) if (total >= list[i].min && total <= list[i].max) return list[i];
    return total > (list.length ? list[list.length - 1].max : 0) ? list[list.length - 1] : list[0];
  }

  /** Lists for the New risk assessment form. */
  function formOptions() {
    const reviewType = run('SELECT id, name FROM customlist_itbs_ins_risk_assmt_rev_typ WHERE isinactive = \'F\' ORDER BY id')
      .map(r => ({ id: String(r.id), name: r.name }));
    const profile = run('SELECT id, name, BUILTIN.DF(custrecord_itbs_ins_risk_profile_type) AS ptype FROM customrecord_itbs_ins_risk_profile_type' +
      ' WHERE isinactive = \'F\' ORDER BY name').map(r => ({ id: String(r.id), name: r.name, type: str(r.ptype) }));
    const allBands = {};
    profile.forEach(p => { allBands[p.id] = bands(p.id); });
    return { reviewType, profile, scores: scores(), bands: allBands, note: NOTE, customers: clients() };
  }

  /** Prospects and customers of SIB (no leads) for the Customer dropdown. */
  function clients() {
    const out = [];
    const paged = query.runSuiteQLPaged({
      query: 'SELECT c.id, c.entityid AS code, c.altname AS name, c.stage, c.' + CRA_DONE + ' AS cra FROM customer c' +
        " WHERE c.subsidiary = ? AND c.isinactive = 'F' AND c.stage IN ('PROSPECT', 'CUSTOMER') ORDER BY UPPER(NVL(c.altname, c.entityid))",
      params: [SIB_SUBSIDIARY], pageSize: 1000
    });
    paged.pageRanges.forEach(range => {
      paged.fetch({ index: range.index }).data.asMappedResults().forEach(r => {
        out.push({ id: String(r.id), code: (r.stage === 'CUSTOMER' ? 'CUS' : 'PRO') + '/SIB/' + str(r.code),
          name: r.name || r.code || '', stage: r.stage === 'CUSTOMER' ? 'Customer' : 'Prospect', cra: r.cra === 'T' });
      });
    });
    return out;
  }

  /** The questions of a risk profile, as NetSuite's "Get Risk Profile Lines" loads them. */
  function questions(profileId) {
    const pid = idOf(profileId);
    if (!pid) throw new Error('Pick a risk profile.');
    const rows = run(
      'SELECT t.id, t.name, t.custrecord_itbs_ins_risk_profile_cat AS cat, t.custrecord_itbs_ins_risk_profile_seq AS seq,' +
      ' BUILTIN.DF(t.custrecord_itbs_ins_risk_prof_assessment) AS master,' +
      ' BUILTIN.DF(m.custrecord_itbs_ins_risk_category) AS mcat, m.custrecord_itbs_ins_risk_scoring AS mscore' +
      ' FROM customrecord_itbs_ins_risk_profile_test t' +
      ' LEFT JOIN customrecord_itbs_ins_risk_master m ON m.id = t.custrecord_itbs_ins_risk_prof_assessment' +
      " WHERE t.custrecord_itbs_ins_risk_profile_test_p = ? AND t.isinactive = 'F'" +
      ' ORDER BY t.custrecord_itbs_ins_risk_profile_seq, t.id', [pid]);
    return rows.map(r => ({
      id: String(r.id), name: str(r.name || r.master), category: str(r.cat || r.mcat).trim(),
      seq: r.seq === null ? null : Number(r.seq), score: r.mscore ? String(r.mscore) : ''
    }));
  }

  /**
   * Create an assessment. v: {customer, reviewType, date (YYYY-MM-DD), profile,
   * rejectReason, note}; lines: [{risk, score}] - every question of the profile, each scored.
   * @returns {{id, name, nsid, total, level, status, approved, craTicked}}
   */
  function create(v, lines) {
    v = v || {};
    const missing = [];
    const customer = idOf(v.customer), reviewType = idOf(v.reviewType), profile = idOf(v.profile);
    if (!customer) missing.push('Customer');
    if (!reviewType) missing.push('Review Type');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str(v.date))) missing.push('Assessment Date');
    if (!profile) missing.push('Risk Profile');
    if (missing.length) throw new Error('Fill in: ' + missing.join(', ') + '.');

    const cust = run("SELECT c.id, c.stage, c.altname, c.entityid FROM customer c WHERE c.id = ? AND c.subsidiary = ? AND c.isinactive = 'F'",
      [customer, SIB_SUBSIDIARY])[0];
    if (!cust) throw new Error('That customer was not found in Safelane.');
    if (cust.stage === 'LEAD') throw new Error('A risk assessment is for a prospect or a customer, not a lead.');

    // Check the lines against the profile's own questions, so nothing can be skipped or added.
    const qs = questions(profile);
    if (!qs.length) throw new Error('This risk profile has no questions in NetSuite.');
    const sc = scores(), scoreById = {};
    sc.forEach(s => { scoreById[s.id] = s.value; });
    const given = {};
    (lines || []).forEach(l => { if (l && idOf(l.risk)) given[String(l.risk)] = str(l.score); });
    const unscored = qs.filter(q => !(given[q.id] in scoreById));
    if (unscored.length) {
      throw new Error('Score every risk factor. Not scored: ' + unscored.slice(0, 4).map(q => q.name).join('; ') + (unscored.length > 4 ? '…' : ''));
    }
    const total = qs.reduce((t, q) => t + scoreById[given[q.id]], 0);
    const band = bandFor(bands(profile), total);
    const high = /high/i.test(band.level);

    const rec = record.create({ type: TYPE, isDynamic: true });
    rec.setValue({ fieldId: F.customer, value: customer });
    // NetSuite writes "Customer" here for every client, prospects included.
    rec.setValue({ fieldId: F.custType, value: 'Customer' });
    rec.setValue({ fieldId: F.reviewType, value: reviewType });
    const p = str(v.date).split('-');
    rec.setValue({ fieldId: F.date, value: new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])) });
    // Setting the profile can make NetSuite's own script add the question lines; clear them so ours are the only ones.
    rec.setValue({ fieldId: F.profile, value: profile });
    for (let i = rec.getLineCount({ sublistId: LINES }) - 1; i >= 0; i--) rec.removeLine({ sublistId: LINES, line: i });
    qs.forEach(q => {
      rec.selectNewLine({ sublistId: LINES });
      rec.setCurrentSublistValue({ sublistId: LINES, fieldId: F.lineRisk, value: Number(q.id) });
      if (q.category) rec.setCurrentSublistValue({ sublistId: LINES, fieldId: F.lineCategory, value: q.category.slice(0, 300) });
      rec.setCurrentSublistValue({ sublistId: LINES, fieldId: F.lineScore, value: Number(given[q.id]) });
      rec.commitLine({ sublistId: LINES });
    });
    rec.setValue({ fieldId: F.total, value: total });
    rec.setValue({ fieldId: F.level, value: band.level });
    rec.setValue({ fieldId: F.interval, value: band.interval });
    if (band.kyc) rec.setValue({ fieldId: F.kyc, value: band.kyc });
    rec.setValue({ fieldId: F.status, value: high ? STATUS.PENDING : STATUS.APPROVED });
    rec.setValue({ fieldId: F.note, value: str(v.note).trim() || NOTE });
    if (v.inactive === true) rec.setValue({ fieldId: 'isinactive', value: true });
    if (str(v.rejectReason).trim()) rec.setValue({ fieldId: F.rejectReason, value: str(v.rejectReason).trim().slice(0, 3900) });
    const nsid = rec.save({ enableSourcing: true, ignoreMandatoryFields: false });

    // NetSuite's own script may adjust the result: read back what was saved.
    const saved = search.lookupFields({ type: TYPE, id: nsid, columns: ['name', F.status, F.total, F.level, F.nextApprover] });
    const st = saved[F.status] && saved[F.status][0] ? Number(saved[F.status][0].value) : (high ? STATUS.PENDING : STATUS.APPROVED);
    const approved = st === STATUS.APPROVED;
    const craTicked = approved ? tickCraCompleted(customer) : false;
    return {
      nsid: String(nsid), name: str(saved.name) || 'RSK-' + nsid, total: Number(saved[F.total]) || total,
      level: str(saved[F.level]) || band.level, approved, status: approved ? 'Approved' : st === STATUS.REJECTED ? 'Rejected' : 'Pending Approval',
      nextApprover: saved[F.nextApprover] && saved[F.nextApprover][0] ? saved[F.nextApprover][0].text : '', craTicked,
      customerStage: cust.stage
    };
  }

  /** Tick CRA Completed on the client (prospect or customer). Returns true when it is ticked. */
  function tickCraCompleted(customerId) {
    try {
      const cur = run('SELECT ' + CRA_DONE + ' AS cra FROM customer WHERE id = ?', [Number(customerId)])[0];
      if (cur && cur.cra === 'T') return true;
      record.submitFields({ type: record.Type.CUSTOMER, id: Number(customerId), values: { [CRA_DONE]: true },
        options: { enableSourcing: false, ignoreMandatoryFields: true } });
      return true;
    } catch (e) {
      log.error({ title: 'portal_cra.tickCraCompleted failed for ' + customerId, details: e });
      return false;
    }
  }

  return { formOptions, questions, create, tickCraCompleted, STATUS, TYPE };
});
