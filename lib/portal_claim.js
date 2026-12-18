/**
 * New claim (Claim Form, customrecord_itbs_claim_form_motor) for the portal.
 *
 *  formOptions()            the form's lists (Type, Status, Liability, Yes/No) and the
 *                           Names of Insured: Safelane clients with a Motor / Non-Motor policy
 *  insured(customerId, type) that client's policies of the type, and what NetSuite fills in
 *                           from the Name of Insured (Address, Email, Telephone (M), Home Number)
 *  policy(policyId)         what NetSuite fills in from the Policy No.: Insurer, Plan, Period of
 *                           Insurance From/To, Insured Value, Fleet, Type, Vehicle - and from the
 *                           vehicle: Make, Model, Year of Make, Type of Body
 *  create(v)                saves the claim
 *
 * Which fields are filled, and from what, is each claim field's own sourcing in NetSuite (customfield.source):
 *   Name of Insured -> Address, Telephone (M) (Mobile Phone), Office Number (Office Phone), Home Number, Email
 *   Policy No.      -> Insurer, Plan, Period of Insurance From/To (Start/End Date), Terms of Insurance, Vehicle
 *   Vehicle         -> Registration Number, Make, Model, Year of Make, Type of Body, Insured Value (Sum Insured)
 * Type, Fleet, Status, BRN and the rest have no source: they are picked or typed on the claim.
 *
 * Clients and policies are always checked against Safelane here, never trusted from the browser.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/search', 'N/log'], (query, record, search, log) => {

  const SIB_SUBSIDIARY = 11;
  const TYPE = 'customrecord_itbs_claim_form_motor';
  const POLICY = 'customsale_itbs_ins_sales_policy';
  // NetSuite's claim forms. Non-Motor (1197) has no Policy No.: the claim is for the client only.
  const NON_MOTOR = '2', FORM = { '2': 1197 };

  // The claim's fields, by the key the portal form uses.
  const F = {
    type: 'custrecord_itbs_type', fleet: 'custrecord_itbs_ins_fleet_claim', handler: 'custrecord_itbs_ins_ref_num',
    policy: 'custrecord_itbs_policy_number', pfrom: 'custrecord_itbs_period_of_insurance_from', pto: 'custrecord_itbs_period_of_insurance_to',
    terms: 'custrecord_itbs_terms_of_insurance', status: 'custrecord268', plan: 'custrecord_itbs_ins_plan_claim', insurer: 'custrecord_itbs_ins_insurer_claim',
    insured: 'custrecord_itbs_name_of_insured', address: 'custrecord_itbs_address', mobile: 'custrecord_itbs_telephone_number',
    office: 'custrecord_itbs_officice_num', home: 'custrecord_itbs_home_number', email: 'custrecord_itbs_email', brn: 'custrecord_itbs_business_reg_num',
    vehicle: 'custrecord_itbs_vehicle', insval: 'custrecord_itbs_isnured_value', reg: 'custrecord_itbs_registration_num', year: 'custrecord_itbs_year_make',
    make: 'custrecord_itbs_make', model: 'custrecord_itbs_model', body: 'custrecord_itbs_type_of_body',
    driverName: 'custrecord_itbs_driver_name', driverAddr: 'custrecord_itbs_driver_address', dob: 'custrecord_itbs_date_of_birth',
    expYrs: 'custrecord_itbs_driving_exp_yrs', licence: 'custrecord_itbs_driving_license_number', expMonths: 'custrecord_driving_exp_months',
    driverTel: 'custrecord_itbs_ins_driver_telephone_no',
    occDate: 'custrecord_itbs_occurance_date', place: 'custrecord_itbs_occurance_place', details: 'custrecord_itbs_etails_of_occurance',
    agreed: 'custrecord_itbs_was_an_agreed_statment', fault: 'custrecord_itbs_are_you_at_fault', policeStation: 'custrecord262',
    damaged: 'custrecord_itbs_vehicle_has_damaged', garage: 'custrecord_itbs_estimate_repairs',
    tpInvolved: 'custrecord_itbs_yhird_party_involved', tpName: 'custrecord_itbs_third_party_name', tpAddr: 'custrecord_itbs_third_party_address',
    tpMob: 'custrecord_itbs_third_party_telephone_nu', tpHome: 'custrecord_itbs_third_party_telephone', tpInsurer: 'custrecord_itbs_insurer_customer',
    tpReg: 'custrecord_itbs_veh_reg_number', tpMake: 'custrecord_itbs_third_make_model', purpose: 'custrecord263',
    claimRef: 'custrecord_itbs_claim_ref_number', liability: 'custrecord_itbs_ins_liability', survDate: 'custrecord_itbs_ins_surveyor_date',
    survName: 'custrecord_itbs_ins_surveyor_name', survReport: 'custrecord_itbs_ins_surveyor_report_date', authDate: 'custrecord_itbs_ins_date_of_authorisatio',
    daysRepair: 'custrecord_itbs_ins_no_days_app_repairs', startRepair: 'custrecord_itbs_ins_start_date_repairs',
    cashOffer: 'custrecord_itbs_ins_cash_offer_amt', cashOfferDate: 'custrecord_itbs_ins_cash_offer_date_rec',
    totalLossDate: 'custrecord_itbs_ins_date_declared_total', totalLossOffer: 'custrecord_itbs_ins_total_lost_offer', cashLoss: 'custrecord_itbs_ins_cash_lost_offer',
    louPayable: 'custrecord_itbs_ins_loss_of_use_amt_pay', louDate: 'custrecord_itbs_ins_date_loss_use_paymen',
    daysRepl: 'custrecord_itbs_ins_no_days_replacement', replDate: 'custrecord_itbs_ins_date_replacement_veh',
    excess: 'custrecord_itbs_ins_excess_amount', refunded: 'custrecord_itbs_ins_date_refunded', louAmt: 'custrecord_itbs_ins_loss_use_amount',
    recovRefunded: 'custrecord_itbs_ins_recove_date_refunded', costRepairs: 'custrecord_itbs_ins_cost_repairs_loss',
    costRefunded: 'custrecord_itbs_ins_date_refunded_cost_r', settled: 'custrecord_itbs_ins_date_claim_settled',
    lossDetails: 'custrecord_itbs_details_of_damage', estimate: 'custrecord_itbs_estimate_loss_damage', docs: 'custrecord264',
    payable: 'custrecord_itbs_ins_claim_amount_payable', exGratia: 'custrecord_itbs_ins_ex_gratia_payment', exReason: 'custrecord_itbs_ins_ex_gratia_reason',
    police: 'custrecord_itbs_police_been_notified', policeAddr: 'custrecord_itbs_address_of_police_statio'
  };
  const KIND = {   // anything not listed is text
    type: 'select', status: 'select', plan: 'select', insurer: 'select', insured: 'select', policy: 'select', vehicle: 'select',
    make: 'select', model: 'select', body: 'select', liability: 'select', agreed: 'select', fault: 'select', tpInvolved: 'select', police: 'select',
    fleet: 'check',
    pfrom: 'date', pto: 'date', dob: 'date', occDate: 'date', survDate: 'date', survReport: 'date', authDate: 'date', startRepair: 'date',
    cashOfferDate: 'date', totalLossDate: 'date', louDate: 'date', replDate: 'date', refunded: 'date', recovRefunded: 'date', costRefunded: 'date', settled: 'date',
    insval: 'int', expYrs: 'int', expMonths: 'int', daysRepair: 'int', daysRepl: 'int', louAmt: 'int', costRepairs: 'int',
    cashOffer: 'num', louPayable: 'num', excess: 'num', estimate: 'num'
  };
  // The Vehicle Insured record a policy points to.
  const VEH = { table: 'customrecord_itbs_ins_vehicles', make: 'custrecord_itbs_ins_pol_vehicle_make', model: 'custrecord_itbs_ins_pol_vehicle_model',
    year: 'custrecord_itbs_ins_pol_veh_year', body: 'custrecord_itbs_ins_veh_ins_class', reg: 'custrecord_itbs_ins_pol_veh_reg_num',
    sumInsured: 'custrecord_itbs_ins_veh_sum_insured' };

  const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  const str = v => (v === null || v === undefined ? '' : String(v));
  const idOf = v => (/^-?\d+$/.test(str(v).trim()) ? Number(v) : null);
  const num = v => { const t = str(v).replace(/[^0-9.\-]/g, ''); if (t === '' || t === '-' || t === '.') return null; const n = Number(t); return isNaN(n) ? null : n; };
  const dmyToIso = s => { const m = str(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : str(s); };
  const isoDate = v => { const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };

  function optionsOf(rec, fieldId) {
    try {
      return rec.getField({ fieldId: fieldId }).getSelectOptions()
        .filter(o => o.value !== '' && o.value !== null).map(o => ({ id: String(o.value), name: o.text }));
    } catch (e) { log.debug({ title: 'claim list not read: ' + fieldId, details: e.message }); return []; }
  }

  /** The form's own lists, and the clients that can claim (with the types of policy they hold). */
  function formOptions() {
    const rec = record.create({ type: TYPE, isDynamic: true });
    const yesNo = optionsOf(rec, F.agreed);
    const out = {
      type: optionsOf(rec, F.type),
      status: optionsOf(rec, F.status),
      liability: optionsOf(rec, F.liability),
      yesNo: yesNo,
      insured: []
    };
    const byId = {};
    // As NetSuite lists them: "588 FLEETLEADER (MAURITIUS) LTD" (number and name).
    run("SELECT t.entity AS id, c.entityid || ' ' || NVL(c.altname, c.companyname) AS name, BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor) AS typ, COUNT(*) AS n" +
      " FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T' JOIN customer c ON c.id = t.entity" +
      " WHERE t.recordtype = ? AND tl.subsidiary = ? GROUP BY t.entity, c.entityid, NVL(c.altname, c.companyname), BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor)",
      [POLICY, SIB_SUBSIDIARY]).forEach(r => {
        const k = String(r.id);
        if (!byId[k]) { byId[k] = { id: k, name: r.name || k, types: [] }; out.insured.push(byId[k]); }
        if (r.typ && byId[k].types.indexOf(r.typ) === -1) byId[k].types.push(r.typ);
      });
    out.insured.sort((a, b) => String(a.name).toUpperCase() < String(b.name).toUpperCase() ? -1 : 1);
    return out;
  }

  /** A Safelane client by internal id (null when it isn't one). */
  function sibCustomer(id) {
    if (!idOf(id)) return null;
    const r = run('SELECT id FROM customer WHERE id = ? AND subsidiary = ?', [idOf(id), SIB_SUBSIDIARY])[0];
    return r ? Number(r.id) : null;
  }

  /** What the claim takes from the Name of Insured. */
  function fromCustomer(custId) {
    const c = run('SELECT c.email, c.mobilephone, c.phone, c.homephone, ea.addrtext FROM customer c LEFT JOIN entityaddress ea ON ea.nkey = c.defaultbillingaddress WHERE c.id = ?', [custId])[0] || {};
    return { address: str(c.addrtext), email: str(c.email), mobile: str(c.mobilephone), office: str(c.phone), home: str(c.homephone) };
  }

  /** A client's policies (of the type, when given) and what the client fills in on the claim. */
  function insured(customerId, type) {
    const custId = sibCustomer(customerId);
    if (!custId) throw new Error('That client is not one of Safelane\'s.');
    const rows = run("SELECT t.id, t.tranid, t.otherrefnum AS ref, BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor) AS typ, t.startdate, t.enddate," +
      " BUILTIN.DF(t.status) AS st, (SELECT NVL(v.companyname, v.entityid) FROM vendor v WHERE v.id = t.custbody_itbs_ins_pls_insurer) AS insurer," +
      " BUILTIN.DF(t.custbody_itbs_ins_opportunity_vehicle) AS veh" +
      " FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'" +
      ' WHERE t.recordtype = ? AND t.entity = ? AND tl.subsidiary = ? ORDER BY t.id DESC', [POLICY, custId, SIB_SUBSIDIARY]);
    const want = str(type).trim();
    const policies = rows.filter(r => !want || !r.typ || r.typ === want).map(r => ({
      id: String(r.id), tranid: r.tranid, ref: str(r.ref), type: str(r.typ), from: str(r.startdate), to: str(r.enddate),
      status: str(r.st).replace(/^.*:\s*/, ''), insurer: str(r.insurer).replace(/^\d+\s+/, ''), vehicle: str(r.veh),
      // As the Policy No. dropdown shows it: number, insurer's policy number, vehicle, period.
      name: [r.tranid, r.ref, r.veh, r.insurer, r.startdate && r.enddate ? r.startdate + ' - ' + r.enddate : ''].filter(Boolean).join(' · ')
    }));
    return { policies: policies, values: fromCustomer(custId) };
  }

  /** What the claim takes from the policy (and its vehicle). Returns { values, names, customer }. */
  function policy(policyId) {
    const id = idOf(policyId);
    const p = id && run("SELECT t.id, t.entity, t.custbody_itbs_ins_pls_insurer AS insurer, (SELECT v.entityid || ' ' || v.companyname FROM vendor v WHERE v.id = t.custbody_itbs_ins_pls_insurer) AS insurername," +
      " t.custbody_itbs_ins_pls_insurance_plan_c AS plan, BUILTIN.DF(t.custbody_itbs_ins_pls_insurance_plan_c) AS planname," +
      " t.custbody_itbs_ins_opportunity_vehicle AS veh, BUILTIN.DF(t.custbody_itbs_ins_opportunity_vehicle) AS vehname," +
      " t.startdate, t.enddate, t.custbody_itbs_ins_insured_value AS insval, t.custbody_itbs_ins_term_of_insurance AS terms," +
      " t.custbody_itbs_ins_type_motor_non_motor AS typ, BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor) AS typname" +
      " FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'" +
      ' WHERE t.id = ? AND t.recordtype = ? AND tl.subsidiary = ?', [id, POLICY, SIB_SUBSIDIARY])[0];
    if (!p) throw new Error('That policy is not one of Safelane\'s.');
    const v = {}, names = {};
    const put = (k, x, n) => { if (x !== null && x !== undefined && x !== '') { v[k] = str(x); if (n) names[k] = str(n); } };
    put('insurer', p.insurer, p.insurername);
    put('plan', p.plan, p.planname);
    put('pfrom', dmyToIso(p.startdate));
    put('pto', dmyToIso(p.enddate));
    put('terms', p.terms);
    put('insval', p.insval);   // the vehicle's Sum Insured, read below, takes over when it has one
    put('type', p.typ, p.typname);
    put('vehicle', p.veh, p.vehname);
    if (p.veh) {
      try {
        const vr = search.lookupFields({ type: VEH.table, id: Number(p.veh), columns: [VEH.make, VEH.model, VEH.year, VEH.body, VEH.reg, VEH.sumInsured] });
        const sel = x => (Array.isArray(x) ? x[0] : null);
        const mk = sel(vr[VEH.make]), md = sel(vr[VEH.model]), bd = sel(vr[VEH.body]);
        if (mk) put('make', mk.value, mk.text);
        if (md) put('model', md.value, md.text);
        put('year', vr[VEH.year]);
        if (bd) put('body', bd.value, bd.text);
        put('reg', vr[VEH.reg]);
        put('insval', vr[VEH.sumInsured]);
      } catch (e) { log.debug({ title: 'claim: vehicle not read', details: e.message }); }
    }
    return { values: v, names: names, customer: String(p.entity) };
  }

  /** Save the claim. v: the portal form's values, keyed as F. */
  function create(v) {
    v = v || {};
    const custId = sibCustomer(v.insured);
    if (!custId) throw new Error('Pick the Name of Insured.');
    const nonMotor = str(v.type) === NON_MOTOR;
    if (nonMotor) delete v.policy;   // not on the Non-Motor form
    const pol = !nonMotor && idOf(v.policy) && policy(v.policy);
    if (!nonMotor && !pol) throw new Error('Pick the Policy No.');
    if (pol && String(pol.customer) !== String(custId)) throw new Error('That policy is not one of this client\'s.');

    const form = FORM[str(v.type)];
    const rec = record.create(form ? { type: TYPE, isDynamic: true, defaultValues: { customform: form } } : { type: TYPE, isDynamic: true });
    const skipped = [];
    // Name of Insured and Policy No. first, so NetSuite's own sourcing runs; then the form's values over it.
    const order = ['type', 'insured', 'policy'].concat(Object.keys(F).filter(k => ['type', 'insured', 'policy'].indexOf(k) === -1));
    order.forEach(k => {
      if (!(k in v)) return;
      const x = v[k], kind = KIND[k] || 'text';
      let val;
      if (kind === 'check') val = x === true || x === 'T' || x === 'true';
      else if (kind === 'select') { val = idOf(x); if (val === null) return; }
      else if (kind === 'date') { val = isoDate(x); if (!val) return; }
      else if (kind === 'int') { val = num(x); if (val === null) return; val = Math.round(val); }
      else if (kind === 'num') { val = num(x); if (val === null) return; }
      else { val = str(x).trim(); if (!val) return; }
      try { rec.setValue({ fieldId: F[k], value: val }); }
      catch (e) { skipped.push(k); log.debug({ title: 'claim field skipped: ' + k, details: e.message }); }
    });
    const id = rec.save({ enableSourcing: false, ignoreMandatoryFields: false });
    const name = (run('SELECT name FROM ' + TYPE + ' WHERE id = ?', [id])[0] || {}).name || ('CLM-' + id);
    return { id: id, name: name, skipped: skipped };
  }

  // Filled in by NetSuite from the policy and its vehicle: never written back by an edit.
  const LOCKED = ['type', 'insured', 'policy', 'plan', 'insurer', 'vehicle', 'make', 'model', 'body'];

  function internalId(ref) {
    const sql = /^\d+$/.test(str(ref)) ? 'SELECT id FROM ' + TYPE + ' WHERE id = ?' : 'SELECT id FROM ' + TYPE + ' WHERE name = ?';
    const row = run(sql, [str(ref)])[0];
    return row ? String(row.id) : null;
  }

  /** A claim as the form holds it, for Edit: values by form key, plus the names of the picked lists. */
  function load(ref) {
    const id = internalId(ref);
    if (!id) throw new Error('Claim ' + ref + ' was not found in NetSuite.');
    const rec = record.load({ type: TYPE, id: Number(id) });
    const values = {}, names = {};
    Object.keys(F).forEach(k => {
      const kind = KIND[k] || 'text';
      let val, txt = '';
      try {
        if (kind === 'check') { values[k] = rec.getValue({ fieldId: F[k] }) === true || rec.getValue({ fieldId: F[k] }) === 'T'; return; }
        val = rec.getValue({ fieldId: F[k] });
        if (kind === 'select' || ['plan', 'insurer', 'vehicle', 'make', 'model', 'body'].indexOf(k) !== -1) { try { txt = rec.getText({ fieldId: F[k] }) || ''; } catch (e) { txt = ''; } }
        else if (kind === 'date') { try { txt = rec.getText({ fieldId: F[k] }) || ''; } catch (e) { txt = ''; } }
      } catch (e) { return; }
      if (val === null || val === undefined || val === '') return;
      if (kind === 'date') { values[k] = dmyToIso(txt); return; }
      values[k] = str(val);
      if (txt) names[k] = txt;
    });
    return { id: id, name: str(rec.getValue({ fieldId: 'name' })), values: values, names: names,
      nonMotor: str(values.type) === NON_MOTOR };
  }

  /** Edit a claim: the form's own values, never the type, client, policy or what comes from the policy. */
  function update(ref, v) {
    v = v || {};
    const id = internalId(ref);
    if (!id) throw new Error('Claim ' + ref + ' was not found in NetSuite.');
    const rec = record.load({ type: TYPE, id: Number(id) });
    const skipped = [];
    Object.keys(F).forEach(k => {
      if (LOCKED.indexOf(k) !== -1 || !(k in v)) return;
      const x = v[k], kind = KIND[k] || 'text';
      let val;
      if (kind === 'check') val = x === true || x === 'T' || x === 'true';
      else if (kind === 'select') { val = idOf(x); }
      else if (kind === 'date') { val = isoDate(x); }
      else if (kind === 'int') { val = num(x); if (val !== null) val = Math.round(val); }
      else if (kind === 'num') { val = num(x); }
      else { val = str(x).trim(); if (!val) val = null; }
      try { rec.setValue({ fieldId: F[k], value: kind === 'check' ? val : (val === null || val === undefined ? null : val) }); }
      catch (e) { skipped.push(k); log.debug({ title: 'claim field skipped: ' + k, details: e.message }); }
    });
    rec.save({ enableSourcing: false, ignoreMandatoryFields: false });
    return { id: id, name: str(rec.getValue({ fieldId: 'name' })) || str(ref), skipped: skipped };
  }

  return { formOptions, insured, policy, create, load, update, TYPE };
});
