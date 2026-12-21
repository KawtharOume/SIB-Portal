/**
 * New Insurance Policy (customsale_itbs_ins_sales_policy) for the portal.
 *
 *  formOptions()        the dropdown lists of SIB's two policy forms, plus the
 *                       customers, quotations, placing orders and vehicles the
 *                       form can be filled from
 *  links(q)             what one choice brings along. Any of
 *                         q.customer  (customer internal id)
 *                         q.quote     (quotation number, EST/SIB/...)
 *                         q.po        (placing order number, PO/SIB/...)
 *                         q.vehicle   (Vehicle Insured internal id)
 *                       is enough: the chain customer -> quotation -> placing order
 *                       -> vehicle is followed both ways and every value the
 *                       policy takes from them is returned, with the quotation's items.
 *  create(v, lines, userId)  saves the policy on SIB Insurance Policy - Motor (288)
 *                       or SIB Insurance Policy Form Non Motor (287)
 *
 * Records are always looked up here within Safelane, by number or by an id
 * that is checked against Safelane - never trusted from the browser as is.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  const SIB_SUBSIDIARY = 11;
  const TYPE = 'customsale_itbs_ins_sales_policy';
  const FORM = { 'Motor': 288, 'Non-Motor': 287 };   // SIB Insurance Policy - Motor / SIB Insurance Policy Form Non Motor
  const F = {
    type: 'custbody_itbs_ins_type_motor_non_motor',
    fleet: 'custbody_itbs_ins_fleet',
    businessType: 'custbody_itbs_ins_business_type',
    policyType: 'custbody_itbs_ins_policy_type',
    opportunity: 'custbody_itbs_ins_pls_opportunity',
    insuredDiff: 'custbody_itbs_ins_insured_diif_client',
    quote: 'custbody_itbs_sib_quotation_ref',
    vehicle: 'custbody_itbs_ins_opportunity_vehicle',
    rto: 'custbody_itbs_ins_pls_rto_num',
    insurer: 'custbody_itbs_ins_pls_insurer',
    plan: 'custbody_itbs_ins_pls_insurance_plan_c',
    policyClass: 'custbody_itbs_ins_policy_class',
    clientRef: 'custbody_itbs_ins_insurance_client_ref',
    coverNote: 'custbody_itbs_ins_cover_note',
    po: 'custbody_itbs_ins_placing_order_po',
    policyNo: 'custbody_itbs_policy_num',
    payType: 'custbody_itbs_ins_premium_pay_type',
    insuredValue: 'custbody_itbs_ins_insured_value',
    addOns: 'custbody_itbs_ins_plan_add_ons',
    renewFlag: 'custbody_itbs_ins_renew_flag',
    renewal: 'custbody_itbs_abc_renewal_check',
    insuranceType: 'custbody_itbs_insurance_type',
    poQuote: 'custbody_itbs_sib_reference_quote',          // on the placing order: its quotation
    poCustomer: 'custbody_itbs_ins_customer_insured',      // on the placing order: the client
    spec: 'custbody_itbs_ins_specification_slip'
  };
  const VEH = {
    table: 'customrecord_itbs_ins_vehicles', reg: 'custrecord_itbs_ins_pol_veh_reg_num', customer: 'custrecord_itbs_customer',
    opportunity: 'custrecord_itbs_ins_vehicle_opportunity', rto: 'custrecord_itbs_ins_vehicle_rto',
    ptype: 'custrecord_itbs_ins_veh_policy_type_covr', sumInsured: 'custrecord_itbs_ins_veh_sum_insured'
  };

  const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  const str = v => (v === null || v === undefined ? '' : String(v));
  const idOf = v => (/^-?\d+$/.test(str(v).trim()) ? Number(v) : null);
  const num = v => {
    const t = str(v).replace(/[^0-9.\-]/g, '');
    if (t === '' || t === '-' || t === '.') return null;
    const n = Number(t);
    return isNaN(n) ? null : n;
  };
  const date = v => {
    const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };
  const iso = d => (d instanceof Date ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : '');
  const tryRun = (title, fn, dflt) => { try { return fn(); } catch (e) { log.debug({ title: 'policy: ' + title, details: e.message }); return dflt; } };

  // clear: when a policy is edited, an emptied box empties the field in NetSuite as well.
  function trySet(rec, fieldId, value, clear) {
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) {
      if (!clear) return;
      value = Array.isArray(value) ? [] : null;
    }
    try { rec.setValue({ fieldId: fieldId, value: value }); }
    catch (e) { log.debug({ title: 'policy field skipped: ' + fieldId, details: e.message }); }
  }

  function optionsOf(rec, fieldId) {
    try {
      return rec.getField({ fieldId: fieldId }).getSelectOptions()
        .filter(o => o.value !== '' && o.value !== null).map(o => ({ id: String(o.value), name: o.text }));
    } catch (e) {
      log.debug({ title: 'policy list not read: ' + fieldId, details: e.message });
      return [];
    }
  }

  /** The policy forms' own lists, and the records a policy is filled from. */
  function formOptions() {
    const out = {};
    ['Motor', 'Non-Motor'].forEach(t => {
      const rec = record.create({ type: TYPE, isDynamic: true, defaultValues: { customform: FORM[t] } });
      tryRun('subsidiary', () => rec.setValue({ fieldId: 'subsidiary', value: SIB_SUBSIDIARY }));
      const read = (k, f) => { const o = optionsOf(rec, f); if (o.length && !(out[k] && out[k].length)) out[k] = o; };
      read('businessType', F.businessType); read('policyType', F.policyType); read('status', 'transtatus');
      read('insuredDiff', F.insuredDiff); read('insurer', F.insurer); read('plan', F.plan);
      read('payType', F.payType); read('addOns', F.addOns); read('renewFlag', F.renewFlag);
      read('partner', 'partner'); read('postingPeriod', 'postingperiod'); read('insuranceType', F.insuranceType);
      read('discountItem', 'discountitem');
    });

    // Safelane's customers, searchable by number, name, NIC/BRN, phone and e-mail.
    out.customer = tryRun('customers', () => run(
      "SELECT c.id, c.entityid AS code, NVL(c.altname, c.companyname) AS name, c.custentity_itbs_customer_nic_passport_id AS nic," +
      " c.custentity_itbs_brn_number AS brn, c.phone, c.mobilephone, c.email, c.salesrep AS rep, c.partner" +
      " FROM customer c WHERE c.subsidiary = ? AND c.isinactive = 'F' AND c.stage = 'CUSTOMER' ORDER BY c.id DESC", [SIB_SUBSIDIARY])
      .slice(0, 5000).map(r => ({ id: String(r.id), name: (r.code ? r.code + ' ' : '') + str(r.name).trim(),
        find: [r.nic, r.brn, r.phone, r.mobilephone, r.email].filter(Boolean).join(' '), rep: str(r.rep), partner: str(r.partner) })), []);

    // Quotations, placing orders and vehicles of those customers (newest first).
    out.quote = tryRun('quotations', () => run(
      "SELECT t.tranid, t.entity, BUILTIN.DF(t." + F.type + ") AS typ FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'" +
      " WHERE t.type = 'Estimate' AND t.voided = 'F' AND tl.subsidiary = ? ORDER BY t.id DESC", [SIB_SUBSIDIARY])
      .slice(0, 4000).map(r => ({ id: r.tranid, name: r.tranid, customer: str(r.entity), type: /non/i.test(str(r.typ)) ? 'Non-Motor' : 'Motor' })), []);
    out.po = tryRun('placing orders', () => run(
      "SELECT t.tranid, t." + F.poCustomer + " AS cust, BUILTIN.DF(t.entity) AS insurer, (SELECT q.tranid FROM transaction q WHERE q.id = t." + F.poQuote + ") AS quote" +
      " FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'" +
      " WHERE t.type = 'PurchOrd' AND tl.subsidiary = ? AND t." + F.poQuote + " IS NOT NULL ORDER BY t.id DESC", [SIB_SUBSIDIARY])
      .slice(0, 4000).map(r => ({ id: r.tranid, name: r.tranid + (r.insurer ? ' · ' + str(r.insurer).replace(/^\d+\s+/, '') : ''), customer: str(r.cust), quote: str(r.quote) })), []);
    out.vehicle = tryRun('vehicles', () => run(
      'SELECT v.id, NVL(v.' + VEH.reg + ', v.name) AS reg, NVL(v.' + VEH.customer + ', (SELECT o.entity FROM transaction o WHERE o.id = v.' + VEH.opportunity + ')) AS cust, v.' + VEH.rto + ' AS rto FROM ' + VEH.table + " v WHERE v.isinactive = 'F' ORDER BY v.id DESC")
      .slice(0, 6000).filter(r => r.reg).map(r => ({ id: String(r.id), name: str(r.reg), customer: str(r.cust), rto: str(r.rto) })), []);
    return out;
  }

  const sibCustomer = id => {
    if (!idOf(id)) return null;
    const r = run('SELECT id FROM customer WHERE id = ? AND subsidiary = ?', [idOf(id), SIB_SUBSIDIARY])[0];
    return r ? Number(r.id) : null;
  };
  const tranByNo = (type, no) => {
    if (!str(no).trim()) return null;
    const r = run("SELECT t.id FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T' WHERE t.type = ? AND t.tranid = ? AND tl.subsidiary = ?",
      [type, str(no).trim(), SIB_SUBSIDIARY])[0];
    return r ? Number(r.id) : null;
  };

  /** A vehicle's own values: registration, customer, RTO, policy type, sum insured. */
  function vehicleRow(id) {
    return run('SELECT v.id, NVL(v.' + VEH.reg + ', v.name) AS reg, NVL(v.' + VEH.customer + ', (SELECT o.entity FROM transaction o WHERE o.id = v.' + VEH.opportunity + ')) AS cust, v.' + VEH.opportunity + ' AS opp, v.' + VEH.rto + ' AS rto, v.' +
      VEH.ptype + ' AS ptype, BUILTIN.DF(v.' + VEH.ptype + ') AS ptypename, v.' + VEH.sumInsured + ' AS si FROM ' + VEH.table + ' v WHERE v.id = ?', [idOf(id)])[0] || null;
  }

  /**
   * Everything one choice brings. Order of trust: the record the user picked,
   * then what it points to. Returns { values, names, lines, choices }.
   */
  function links(q) {
    q = q || {};
    const v = {}, names = {};
    const put = (k, x, n) => { if (x !== null && x !== undefined && x !== '') { v[k] = str(x); if (n) names[k] = str(n); } };
    let quoteId = null, poId = null, vehId = null, custId = null;

    if (q.po) {
      poId = tranByNo('PurchOrd', q.po);
      if (!poId) throw new Error('Placing order ' + q.po + ' was not found.');
    }
    if (q.quote) {
      quoteId = tranByNo('Estimate', q.quote);
      if (!quoteId) throw new Error('Quotation ' + q.quote + ' was not found.');
    }
    if (q.vehicle) {
      const vr = vehicleRow(q.vehicle);
      if (!vr) throw new Error('That vehicle was not found.');
      vehId = Number(vr.id);
      if (!q.customer && vr.cust) custId = sibCustomer(vr.cust);
      if (!quoteId) {
        const r = run("SELECT MAX(t.id) AS id FROM transaction t WHERE t.type = 'Estimate' AND t.voided = 'F' AND t." + F.vehicle + ' = ?', [vehId])[0];
        if (r && r.id) quoteId = Number(r.id);
      }
    }
    if (poId && !quoteId) {
      const r = run('SELECT ' + F.poQuote + ' AS q FROM transaction WHERE id = ?', [poId])[0];
      if (r && r.q) quoteId = Number(r.q);
    }
    if (q.customer) {
      custId = sibCustomer(q.customer);
      if (!custId) throw new Error('Pick the customer again.');
    }

    // The quotation: customer, opportunity, vehicle, plan, policy class, classification, sales rep, items.
    let lines = [];
    if (!quoteId && custId && !q.quote) {
      // Only the customer was given: their newest quotation that is not on a policy yet.
      const r = run("SELECT MAX(t.id) AS id FROM transaction t WHERE t.type = 'Estimate' AND t.voided = 'F' AND t.entity = ?" +
        ' AND NOT EXISTS (SELECT 1 FROM transaction p WHERE p.recordtype = ? AND p.' + F.quote + ' = t.id)', [custId, TYPE])[0];
      if (r && r.id) quoteId = Number(r.id);
    }
    if (quoteId) {
      const qr = record.load({ type: record.Type.ESTIMATE, id: quoteId });
      const g = f => tryRun('quote ' + f, () => qr.getValue(f), '');
      const t = f => tryRun('quote text ' + f, () => str(qr.getText(f)), '');
      const ent = Number(g('entity'));
      if (custId && ent !== custId) throw new Error('Quotation ' + qr.getValue('tranid') + ' belongs to another customer.');
      custId = sibCustomer(ent) || custId;
      put('quote', g('tranid'));
      v.type = /non/i.test(t(F.type)) ? 'Non-Motor' : 'Motor';
      v.fleet = g(F.fleet) === true;
      put('opportunity', g('opportunity') || g(F.opportunity), t('opportunity') || t(F.opportunity));
      if (!vehId && g(F.vehicle)) vehId = Number(g(F.vehicle));
      put('plan', g(F.plan), t(F.plan));
      put('policyClass', g(F.policyClass), t(F.policyClass));
      put('cls', g('class'), t('class'));
      put('dept', g('department'), t('department'));
      put('location', g('location'), t('location'));
      put('rep', g('salesrep'), t('salesrep'));
      put('partner', g('partner'), t('partner'));
      const spec = g(F.spec);
      if (spec) {
        const s = run('SELECT ' + F.insurer + ' AS ins, BUILTIN.DF(' + F.insurer + ') AS insname FROM transaction WHERE id = ?', [Number(spec)])[0];
        if (s && s.ins) put('insurer', s.ins, s.insname);
      }
      const n = tryRun('quote lines', () => qr.getLineCount({ sublistId: 'item' }), 0);
      for (let i = 0; i < n; i++) {
        const gl = f => tryRun('line', () => qr.getSublistValue({ sublistId: 'item', fieldId: f, line: i }), '');
        const tl = f => tryRun('line', () => str(qr.getSublistText({ sublistId: 'item', fieldId: f, line: i })), '');
        lines.push({ itemId: str(gl('item')), item: tl('item'), code: tl('item'), description: str(gl('description')),
          qty: str(gl('quantity')), rate: str(gl('rate')), amount: str(gl('amount')), tax: str(gl('taxcode')) });
      }
      if (!poId) {
        const r = run("SELECT MAX(t.id) AS id FROM transaction t WHERE t.type = 'PurchOrd' AND t." + F.poQuote + ' = ?', [quoteId])[0];
        if (r && r.id) poId = Number(r.id);
      }
    }
    // The placing order: the insurer it was placed with (wins over the slip's), and the plan.
    if (poId) {
      const p = run('SELECT tranid, entity, BUILTIN.DF(entity) AS ins, ' + F.plan + ' AS plan, BUILTIN.DF(' + F.plan + ') AS planname FROM transaction WHERE id = ?', [poId])[0] || {};
      put('po', p.tranid);
      put('insurer', p.entity, str(p.ins).replace(/^\d+\s+/, ''));
      if (!v.plan) put('plan', p.plan, p.planname);
    }
    // The vehicle: registration, RTO, policy type, insured value.
    if (vehId) {
      const vr = vehicleRow(vehId);
      if (vr) {
        if (custId && vr.cust && Number(vr.cust) !== custId) throw new Error('Vehicle ' + vr.reg + ' belongs to another customer.');
        put('vehicle', vr.id, vr.reg);
        put('rto', vr.rto);
        put('policyType', vr.ptype, vr.ptypename);
        put('insuredValue', vr.si);
        if (!custId && vr.cust) custId = sibCustomer(vr.cust);
        if (!v.type) v.type = 'Motor';
      }
    }
    if (custId) {
      const c = run('SELECT id, entityid AS code, NVL(altname, companyname) AS name, salesrep AS rep, BUILTIN.DF(salesrep) AS repname FROM customer WHERE id = ?', [custId])[0] || {};
      put('customer', c.id, (c.code ? c.code + ' ' : '') + str(c.name).trim());
      if (!v.rep) put('rep', c.rep, c.repname);
    }

    // The customer's records to choose from, once the customer is known.
    const choices = {};
    if (custId) {
      choices.quote = run("SELECT t.tranid, BUILTIN.DF(t." + F.type + ") AS typ FROM transaction t WHERE t.type = 'Estimate' AND t.voided = 'F' AND t.entity = ? ORDER BY t.id DESC", [custId])
        .map(r => ({ id: r.tranid, name: r.tranid, customer: String(custId), type: /non/i.test(str(r.typ)) ? 'Non-Motor' : 'Motor' }));
      choices.vehicle = tryRun('customer vehicles', () => run('SELECT v.id, NVL(v.' + VEH.reg + ', v.name) AS reg, v.' + VEH.rto + ' AS rto FROM ' + VEH.table + ' v WHERE (v.' + VEH.customer + ' = ? OR v.' + VEH.opportunity +
        " IN (SELECT o.id FROM transaction o WHERE o.type = 'Opprtnty' AND o.entity = ?)) AND v.isinactive = 'F' ORDER BY v.id DESC", [custId, custId])
        .filter(r => r.reg).map(r => ({ id: String(r.id), name: str(r.reg), customer: String(custId), rto: str(r.rto) })), []);
      choices.opportunity = run("SELECT t.id, t.tranid FROM transaction t WHERE t.type = 'Opprtnty' AND t.entity = ? ORDER BY t.id DESC", [custId])
        .map(r => ({ id: String(r.id), name: r.tranid }));
    }
    // Policy already issued on this quotation?
    let already = '';
    if (quoteId) {
      const r = run('SELECT MAX(tranid) AS no FROM transaction WHERE recordtype = ? AND ' + F.quote + ' = ?', [TYPE, quoteId])[0];
      already = (r && r.no) || '';
    }
    log.audit({ title: 'policy links', details: JSON.stringify({ ask: q, quoteId, poId, vehId, custId }) });
    return { values: v, names: names, lines: lines, choices: choices, already: already };
  }

  function addLines(rec, lines) {
    lines.forEach((l, i) => {
      rec.selectNewLine({ sublistId: 'item' });
      if (String(l.itemId) === '-2') {
        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: -2 });
      } else {
        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: idOf(l.itemId) });
        if (num(l.qty) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: num(l.qty) });
        if (l.description) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'description', value: str(l.description).slice(0, 999) });
        if (num(l.rate) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: num(l.rate) });
        if (num(l.amount) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: num(l.amount) });
        if (idOf(l.taxCode)) { try { rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode', value: idOf(l.taxCode) }); } catch (e) { /* not on this form */ } }
      }
      try { rec.commitLine({ sublistId: 'item' }); }
      catch (err) { throw new Error('Line ' + (i + 1) + ': ' + (err.message || err)); }
    });
  }

  /** Mandatory fields as the two NetSuite forms mark them; returns the customer id. */
  function checkValues(v, type, lines) {
    const missing = [];
    const cust = sibCustomer(v.customer);
    if (!idOf(v.businessType)) missing.push('Business Type');
    if (!cust) missing.push('Customer');
    if (!date(v.date)) missing.push('Date');
    if (!idOf(v.subsidiary)) missing.push('Subsidiary');
    if (!idOf(v.location)) missing.push('Location');
    if (type === 'Motor') {
      if (!idOf(v.vehicle)) missing.push('Vehicle');
      if (!idOf(v.insurer)) missing.push('Insurer');
      if (!idOf(v.plan)) missing.push('Plan');
      if (!idOf(v.policyClass)) missing.push('Policy Class');
      if (!idOf(v.renewFlag)) missing.push('Renewable Flag');
    } else if (!idOf(v.postingPeriod)) missing.push('Posting Period');
    if (!lines.length) missing.push('at least one item');
    if (missing.length) throw new Error('Please fill in: ' + missing.join(', ') + '.');
    if (idOf(v.subsidiary) !== SIB_SUBSIDIARY) throw new Error('Policies are raised under Safelane Insurance Brokers Ltd.');

    const quoteId = v.quote ? tranByNo('Estimate', v.quote) : null;
    if (v.quote && !quoteId) throw new Error('Quotation ' + v.quote + ' was not found.');
    const poId = v.po ? tranByNo('PurchOrd', v.po) : null;
    if (v.po && !poId) throw new Error('Placing order ' + v.po + ' was not found.');
    if (type === 'Motor') {
      const vr = vehicleRow(v.vehicle);
      if (!vr) throw new Error('That vehicle was not found.');
      if (vr.cust && Number(vr.cust) !== cust) throw new Error('Vehicle ' + vr.reg + ' belongs to another customer.');
    }
    return { cust, quoteId, poId };
  }

  /** Puts the form's values on the record: a new policy, or (upd) an edited one where emptied boxes are cleared. */
  function fillValues(rec, v, type, k, upd) {
    const set = (f, x) => trySet(rec, f, x, upd);
    rec.setValue({ fieldId: 'entity', value: k.cust });
    trySet(rec, 'subsidiary', SIB_SUBSIDIARY);
    trySet(rec, 'trandate', date(v.date));
    if (!upd) {
      try {
        const opt = rec.getField({ fieldId: F.type }).getSelectOptions().filter(o => o.text === type)[0];
        trySet(rec, F.type, opt ? opt.value : (type === 'Motor' ? 1 : 2));
      } catch (e) { trySet(rec, F.type, type === 'Motor' ? 1 : 2); }
    }
    rec.setValue({ fieldId: F.businessType, value: idOf(v.businessType) });
    trySet(rec, 'transtatus', str(v.status));
    set('memo', str(v.memo).slice(0, 999));
    set('class', idOf(v.cls));
    set('department', idOf(v.dept));
    rec.setValue({ fieldId: 'location', value: idOf(v.location) });
    set('salesrep', idOf(v.rep));
    set('partner', idOf(v.partner));
    set('opportunity', idOf(v.opportunity));
    set(F.opportunity, idOf(v.opportunity));
    set(F.quote, k.quoteId);
    set('startdate', date(v.startDate));
    set('enddate', date(v.endDate));
    if (type === 'Motor') {
      trySet(rec, F.fleet, v.fleet === true || v.fleet === 'true');
      set(F.policyType, idOf(v.policyType));
      set(F.insuredDiff, idOf(v.insuredDiff));
      rec.setValue({ fieldId: F.vehicle, value: idOf(v.vehicle) });
      set(F.rto, str(v.rto));
      rec.setValue({ fieldId: F.insurer, value: idOf(v.insurer) });
      rec.setValue({ fieldId: F.plan, value: idOf(v.plan) });
      rec.setValue({ fieldId: F.policyClass, value: idOf(v.policyClass) });
      set(F.clientRef, str(v.clientRef));
      set(F.coverNote, str(v.coverNote));
      set(F.po, k.poId);
      set(F.policyNo, str(v.policyNo));
      set(F.payType, idOf(v.payType));
      set(F.insuredValue, num(v.insuredValue));
      set(F.addOns, str(v.addOns).split(',').map(idOf).filter(Boolean));
      rec.setValue({ fieldId: F.renewFlag, value: idOf(v.renewFlag) });
      trySet(rec, F.renewal, v.renewal === true || v.renewal === 'true');
    } else {
      rec.setValue({ fieldId: 'postingperiod', value: idOf(v.postingPeriod) });
      set('duedate', date(v.dueDate));
      set(F.insuranceType, idOf(v.insuranceType));
      // Not on the Non-Motor form, but kept on the record as NetSuite does when the quote is set.
      trySet(rec, F.insurer, idOf(v.insurer));
      trySet(rec, F.plan, idOf(v.plan));
    }
  }

  function replaceLines(rec, v, lines) {
    for (let i = rec.getLineCount({ sublistId: 'item' }) - 1; i >= 0; i--) {
      try { rec.removeLine({ sublistId: 'item', line: i }); } catch (e) { break; }
    }
    addLines(rec, lines);
    trySet(rec, 'discountitem', idOf(v.discountItem), true);
    if (v.discountItem && num(v.discountRate) !== null) trySet(rec, 'discountrate', str(v.discountRate));
  }

  /** New policy. Mandatory fields as the two NetSuite forms mark them. */
  function create(v, lines, userId) {
    v = v || {};
    const type = v.type === 'Non-Motor' ? 'Non-Motor' : 'Motor';
    lines = (lines || []).filter(l => idOf(l.itemId));
    const k = checkValues(v, type, lines);
    const rec = record.create({ type: TYPE, isDynamic: true, defaultValues: { customform: FORM[type] } });
    fillValues(rec, v, type, k, false);
    replaceLines(rec, v, lines);
    const id = rec.save({ enableSourcing: true, ignoreMandatoryFields: false });
    const row = run('SELECT tranid FROM transaction WHERE id = ?', [id])[0] || {};
    log.audit({ title: 'policy created', details: JSON.stringify({ id, by: userId, type }) });
    return { id: String(id), tranid: row.tranid || String(id) };
  }

  /** A policy of Safelane by its number. */
  function findPolicy(tranid) {
    const r = run("SELECT t.id FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T' WHERE t.recordtype = ? AND t.tranid = ? AND tl.subsidiary = ?",
      [TYPE, str(tranid).trim(), SIB_SUBSIDIARY])[0];
    if (!r) throw new Error('Policy ' + tranid + ' was not found.');
    return Number(r.id);
  }
  const typeOfRecord = rec => (Number(rec.getValue({ fieldId: 'customform' })) === FORM['Non-Motor'] ||
    /non/i.test(str(tryRun('type', () => rec.getText({ fieldId: F.type }), ''))) ? 'Non-Motor' : 'Motor');

  // The Edit form's boxes and where they live on the record. kind: id (a list), text, num, date, bool, multi, tran (shown by its number).
  const EDIT_MAP = {
    businessType: [F.businessType, 'id'], status: ['transtatus', 'id'], date: ['trandate', 'date'], cls: ['class', 'id'], memo: ['memo', 'text'],
    customer: ['entity', 'id'], quote: [F.quote, 'tran'], opportunity: ['opportunity', 'id'], rep: ['salesrep', 'id'], partner: ['partner', 'id'],
    startDate: ['startdate', 'date'], endDate: ['enddate', 'date'], subsidiary: ['subsidiary', 'id'], dept: ['department', 'id'], location: ['location', 'id'],
    fleet: [F.fleet, 'bool'], policyType: [F.policyType, 'id'], insuredDiff: [F.insuredDiff, 'id'], vehicle: [F.vehicle, 'id'], rto: [F.rto, 'text'],
    insurer: [F.insurer, 'id'], plan: [F.plan, 'id'], policyClass: [F.policyClass, 'id'], clientRef: [F.clientRef, 'text'], coverNote: [F.coverNote, 'text'],
    po: [F.po, 'tran'], policyNo: [F.policyNo, 'text'], payType: [F.payType, 'id'], insuredValue: [F.insuredValue, 'num'], addOns: [F.addOns, 'multi'],
    renewFlag: [F.renewFlag, 'id'], renewal: [F.renewal, 'bool'], postingPeriod: ['postingperiod', 'id'], dueDate: ['duedate', 'date'],
    insuranceType: [F.insuranceType, 'id']
  };

  /** What the Edit form is filled with: the saved policy's values, by the New form's own keys, with the names of its list choices and its items. */
  function editData(tranid) {
    const id = findPolicy(tranid);
    const rec = record.load({ type: TYPE, id: id });
    const type = typeOfRecord(rec);
    const values = { type }, names = {};
    Object.keys(EDIT_MAP).forEach(key => {
      const fid = EDIT_MAP[key][0], kind = EDIT_MAP[key][1];
      let x = tryRun('read ' + fid, () => rec.getValue({ fieldId: fid }), '');
      if (x === '' || x === null || x === undefined || (Array.isArray(x) && !x.length)) return;
      if (kind === 'bool') { values[key] = x === true || x === 'T'; return; }
      if (kind === 'date') { values[key] = iso(x instanceof Date ? x : new Date(x)); return; }
      if (kind === 'multi') { values[key] = [].concat(x).map(String).join(','); return; }
      if (kind === 'tran') {
        const t = run('SELECT tranid FROM transaction WHERE id = ?', [Number(x)])[0];
        if (t) { values[key] = str(t.tranid); names[key] = str(t.tranid); }
        return;
      }
      values[key] = str(x);
      if (kind === 'id') { const t = tryRun('text ' + fid, () => str(rec.getText({ fieldId: fid })), ''); if (t) names[key] = t; }
    });
    const di = tryRun('discount', () => rec.getValue({ fieldId: 'discountitem' }), '');
    if (di) { values.discountItem = str(di); values.discountRate = str(tryRun('rate', () => rec.getValue({ fieldId: 'discountrate' }), '')); }
    const lines = [], n = tryRun('line count', () => rec.getLineCount({ sublistId: 'item' }), 0);
    for (let i = 0; i < n; i++) {
      const gl = f => tryRun('line', () => rec.getSublistValue({ sublistId: 'item', fieldId: f, line: i }), '');
      const tl = f => tryRun('line', () => str(rec.getSublistText({ sublistId: 'item', fieldId: f, line: i })), '');
      if (str(gl('item')) === '' ) continue;
      lines.push({ itemId: str(gl('item')), item: tl('item'), code: tl('item'), description: str(gl('description')),
        qty: str(gl('quantity')), rate: str(gl('rate')), amount: str(gl('amount')), tax: str(gl('taxcode')) });
    }
    return { values, names, lines, type, id: String(id) };
  }

  /**
   * Saves the Edit form on the same policy. The policy keeps its own form (Motor / Non-Motor);
   * the items are replaced only when they are sent (the form sends them when they were changed).
   */
  function update(tranid, v, lines, userId) {
    v = v || {};
    const id = findPolicy(tranid);
    const rec = record.load({ type: TYPE, id: id, isDynamic: true });
    const type = typeOfRecord(rec);
    const sent = Array.isArray(lines);
    const kept = sent ? lines.filter(l => idOf(l.itemId)) : [{ itemId: 'kept' }];
    const k = checkValues(v, type, kept);
    fillValues(rec, v, type, k, true);
    if (sent) replaceLines(rec, v, kept);
    rec.save({ enableSourcing: false, ignoreMandatoryFields: false });
    log.audit({ title: 'policy updated', details: JSON.stringify({ id, by: userId, type }) });
    return { id: String(id), tranid: str(tranid) };
  }

  return { formOptions, links, create, editData, update, TYPE };
});
