/**
 * New quotation (NetSuite estimate) for the portal.
 *
 *  formOptions()         the dropdown lists of SIB's estimate forms, as NetSuite has them
 *  links(q)              what a choice on the form brings along:
 *                          q.entity      -> that lead/prospect's opportunities
 *                          q.opportunity -> its specification slips, and the values the quote takes from it
 *                          q.spec        -> the values and item lines the quote takes from the slip
 *  create(v, lines, userId)  saves the estimate on SIB Estimate Motor / Non Motor
 *
 * Opportunities and slips are always looked up here by their number, and a
 * lead/prospect only within Safelane, never trusting an internal id from the browser.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  const SIB_SUBSIDIARY = 11;
  const FORM = { 'Motor': 321, 'Non-Motor': 319 };   // SIB Estimate Motor / SIB Estimate Non Motor
  const SPEC = 'customsale_itbs_ins_specif_slip';
  const F = {
    type: 'custbody_itbs_ins_type_motor_non_motor',
    fleet: 'custbody_itbs_ins_fleet',
    policyClass: 'custbody_itbs_ins_policy_class',
    opportunity: 'custbody_itbs_ins_pls_opportunity',
    spec: 'custbody_itbs_ins_specification_slip',
    vehicle: 'custbody_itbs_ins_opportunity_vehicle',
    plan: 'custbody_itbs_ins_pls_insurance_plan_c',
    vendorBill: 'custbody_itbs_vendor_bill_ref',
    createdBy: 'custbody_itbs_created_by'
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

  function trySet(rec, fieldId, value) {
    if (value === null || value === undefined || value === '') return;
    try { rec.setValue({ fieldId: fieldId, value: value }); }
    catch (e) { log.debug({ title: 'quotation field skipped: ' + fieldId, details: e.message }); }
  }

  /** NetSuite's own options for a field on the estimate form: [{id, name}]. */
  function optionsOf(rec, fieldId) {
    try {
      return rec.getField({ fieldId: fieldId }).getSelectOptions()
        .filter(o => o.value !== '' && o.value !== null).map(o => ({ id: String(o.value), name: o.text }));
    } catch (e) {
      log.debug({ title: 'quotation list not read: ' + fieldId, details: e.message });
      return [];
    }
  }

  /**
   * The lists the estimate form has and the opportunity form doesn't
   * (the others - status, sales rep, class, department, location,
   * currency, tax codes - are the same lists as New opportunity).
   */
  function formOptions() {
    const rec = record.create({ type: record.Type.ESTIMATE, isDynamic: true, defaultValues: { customform: FORM.Motor } });
    const out = {
      estStatus: optionsOf(rec, 'entitystatus'),
      leadSource: optionsOf(rec, 'leadsource'),
      forecastType: optionsOf(rec, 'forecasttype'),
      plan: optionsOf(rec, F.plan),
      type: optionsOf(rec, F.type)
    };
    // Vendor bills of Safelane, newest first (the field NetSuite links a quote's bill with).
    try {
      out.vendorBill = run(
        "SELECT t.id, t.tranid, BUILTIN.DF(t.entity) AS vendor FROM transaction t WHERE t.type = 'VendBill' AND t.subsidiary = ? ORDER BY t.id DESC",
        [SIB_SUBSIDIARY]).slice(0, 2000).map(r => ({ id: String(r.id), name: 'Bill #' + (r.tranid || r.id) + (r.vendor ? ' · ' + r.vendor : '') }));
    } catch (e) { out.vendorBill = []; log.debug({ title: 'quotation vendor bills not read', details: e.message }); }
    return out;
  }

  function findTran(sql, tranid) {
    const rows = run(sql, [str(tranid)]);
    return rows.length ? Number(rows[0].id) : null;
  }
  const findOpp = t => findTran("SELECT id FROM transaction WHERE type = 'Opprtnty' AND tranid = ?", t);
  const findSpec = t => findTran("SELECT id FROM transaction WHERE recordtype = '" + SPEC + "' AND tranid = ?", t);

  /** A lead/prospect of Safelane's, by internal id (null when it isn't one). */
  function sibEntity(id) {
    if (!idOf(id)) return null;
    const rows = run('SELECT id FROM customer WHERE id = ? AND subsidiary = ?', [idOf(id), SIB_SUBSIDIARY]);
    return rows.length ? Number(rows[0].id) : null;
  }

  /** The values a quotation takes from an opportunity or a spec slip, keyed as the portal form keys them. */
  function valuesFrom(rec) {
    const val = f => { try { return rec.getValue(f); } catch (e) { return ''; } };
    const txt = f => { try { return str(rec.getText(f)); } catch (e) { return ''; } };
    const v = {}, names = {};
    const put = (k, f) => { const x = val(f); if (x !== '' && x !== null && x !== undefined) { v[k] = str(x); const t = txt(f); if (t) names[k] = t; } };
    v.type = /non/i.test(txt(F.type)) ? 'Non-Motor' : 'Motor';
    v.fleet = val(F.fleet) === true;
    put('entity', 'entity');
    put('policyClass', F.policyClass);
    put('cls', 'class');
    put('dept', 'department');
    put('location', 'location');
    put('rep', 'salesrep');
    put('currency', 'currency');
    put('leadSource', 'leadsource');
    put('vehicle', F.vehicle);
    put('plan', F.plan);
    const ex = val('exchangerate');
    if (ex) v.exchangeRate = Number(ex).toFixed(2);
    const ec = val('expectedclosedate');
    if (ec instanceof Date) v.expClose = iso(ec);
    const lines = [];
    let n = 0;
    try { n = rec.getLineCount({ sublistId: 'item' }); } catch (e) { n = 0; }
    for (let i = 0; i < n; i++) {
      const g = f => { try { return rec.getSublistValue({ sublistId: 'item', fieldId: f, line: i }); } catch (e) { return ''; } };
      const t = f => { try { return str(rec.getSublistText({ sublistId: 'item', fieldId: f, line: i })); } catch (e) { return ''; } };
      lines.push({ itemId: str(g('item')), item: t('item'), code: t('item'), description: str(g('description')),
        qty: str(g('quantity')), rate: str(g('rate')), amount: str(g('amount')), tax: str(g('taxcode')) });
    }
    return { values: v, names: names, lines: lines };
  }

  /**
   * What picking a Lead/Prospect, an Opportunity or a Specification Slip brings, as
   * NetSuite's Create Quotation would: the opportunities of that lead/prospect,
   * the slips made from that opportunity, and the values (and items) to fill in.
   */
  function links(q) {
    q = q || {};
    const out = {};
    if (q.entity) {
      const ent = sibEntity(q.entity);
      out.opps = !ent ? [] : run(
        "SELECT t.tranid, t.title, BUILTIN.DF(t.entitystatus) AS status, BUILTIN.DF(t." + F.type + ") AS typ, BUILTIN.DF(t." + F.policyClass + ") AS pclass" +
        " FROM transaction t WHERE t.type = 'Opprtnty' AND t.entity = ? ORDER BY t.id DESC", [ent])
        .map(r => ({ id: r.tranid, name: r.tranid + [r.pclass, r.status].filter(Boolean).map(x => ' · ' + x).join(''), type: r.typ || '' }));
    }
    if (q.opportunity) {
      const oppId = findOpp(q.opportunity);
      if (!oppId) throw new Error('Opportunity ' + q.opportunity + ' was not found.');
      out.specs = run(
        "SELECT t.tranid, (SELECT NVL(e.altname, e.entityid) FROM entity e WHERE e.id = t.custbody_itbs_ins_pls_insurer) AS insurer, BUILTIN.DF(t.status) AS status FROM transaction t" +
        " WHERE t.recordtype = '" + SPEC + "' AND t." + F.opportunity + ' = ? ORDER BY t.id DESC', [oppId])
        .map(r => ({ id: r.tranid, name: r.tranid + [r.insurer, str(r.status).replace(/^.*:\s*/, '')].filter(Boolean).map(x => ' · ' + x).join('') }));
      const opp = valuesFrom(record.load({ type: record.Type.OPPORTUNITY, id: oppId }));
      out.fromOpp = opp;
      // The vehicle insured on the opportunity, when its Vehicle field is empty.
      if (!opp.values.vehicle) {
        try {
          const veh = run('SELECT id FROM customrecord_itbs_ins_vehicles WHERE custrecord_itbs_ins_vehicle_opportunity = ? ORDER BY id DESC', [oppId])[0];
          if (veh) opp.values.vehicle = String(veh.id);
        } catch (e) { log.debug({ title: 'quotation: vehicle not read', details: e.message }); }
      }
    }
    if (q.spec) {
      const specId = findSpec(q.spec);
      if (!specId) throw new Error('Specification slip ' + q.spec + ' was not found.');
      out.fromSpec = valuesFrom(record.load({ type: SPEC, id: specId }));
    }
    return out;
  }

  function addLines(rec, lines) {
    lines.forEach((l, i) => {
      rec.selectNewLine({ sublistId: 'item' });
      if (String(l.itemId) === '-2') {   // NetSuite's Subtotal line
        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: -2 });
      } else {
        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: idOf(l.itemId) });
        if (num(l.qty) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: num(l.qty) });
        if (l.description) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'description', value: str(l.description).slice(0, 999) });
        if (num(l.rate) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: num(l.rate) });
        if (num(l.amount) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: num(l.amount) });
        if (idOf(l.taxCode)) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode', value: idOf(l.taxCode) });
      }
      try { rec.commitLine({ sublistId: 'item' }); }
      catch (err) { throw new Error('Line ' + (i + 1) + ': ' + (err.message || err)); }
    });
  }

  /** New quotation from the portal form. Created By is the signed-in user. */
  function create(v, lines, userId) {
    v = v || {};
    const type = v.type === 'Non-Motor' ? 'Non-Motor' : 'Motor';
    lines = (lines || []).filter(l => idOf(l.itemId));
    const missing = [];
    if (!sibEntity(v.entity)) missing.push('Lead/Prospect');
    if (type === 'Motor' && !str(v.opportunity).trim()) missing.push('Opportunity');
    if (!str(v.spec).trim()) missing.push('Specification Slip');
    if (!date(v.date)) missing.push('Date');
    if (!idOf(v.status)) missing.push('Status');
    if (!idOf(v.policyClass)) missing.push('Policy Class');
    if (!date(v.expClose)) missing.push('Exp. Close');
    if (num(v.probability) === null) missing.push('Probability');
    if (!idOf(v.dept)) missing.push('Department');
    if (!idOf(v.cls)) missing.push('Class');
    if (!idOf(v.location)) missing.push('Location');
    if (!idOf(v.currency)) missing.push('Currency');
    if (type === 'Motor' && !idOf(v.vehicle)) missing.push('Vehicle');
    if (!lines.length) missing.push('at least one item');
    if (missing.length) throw new Error('Please fill in: ' + missing.join(', ') + '.');

    const oppId = v.opportunity ? findOpp(v.opportunity) : null;
    if (v.opportunity && !oppId) throw new Error('Opportunity ' + v.opportunity + ' was not found.');
    const specId = findSpec(v.spec);
    if (!specId) throw new Error('Specification slip ' + v.spec + ' was not found.');

    const rec = record.create({ type: record.Type.ESTIMATE, isDynamic: true, defaultValues: { customform: FORM[type] } });
    rec.setValue({ fieldId: 'entity', value: sibEntity(v.entity) });
    trySet(rec, 'subsidiary', SIB_SUBSIDIARY);
    trySet(rec, 'currency', idOf(v.currency));
    if (num(v.exchangeRate) !== null) trySet(rec, 'exchangerate', num(v.exchangeRate));
    trySet(rec, 'trandate', date(v.date));
    // Type: matched by its name in NetSuite's list (Motor is 1).
    try {
      const opt = rec.getField({ fieldId: F.type }).getSelectOptions().filter(o => o.text === type)[0];
      trySet(rec, F.type, opt ? opt.value : (type === 'Motor' ? 1 : null));
    } catch (e) { trySet(rec, F.type, type === 'Motor' ? 1 : null); }
    if (type === 'Motor') trySet(rec, F.fleet, v.fleet === true || v.fleet === 'T' || v.fleet === 'true');
    if (oppId) { trySet(rec, 'opportunity', oppId); trySet(rec, F.opportunity, oppId); }
    rec.setValue({ fieldId: F.spec, value: specId });
    rec.setValue({ fieldId: 'entitystatus', value: idOf(v.status) });
    trySet(rec, 'probability', num(v.probability));
    trySet(rec, 'expectedclosedate', date(v.expClose));
    trySet(rec, 'duedate', date(v.expires));
    trySet(rec, 'salesrep', idOf(v.rep));
    if (v.memo) trySet(rec, 'memo', str(v.memo).slice(0, 999));
    rec.setValue({ fieldId: F.policyClass, value: idOf(v.policyClass) });
    trySet(rec, F.vendorBill, idOf(v.vendorBill));
    trySet(rec, 'leadsource', idOf(v.leadSource));
    trySet(rec, 'forecasttype', idOf(v.forecastType));
    rec.setValue({ fieldId: 'department', value: idOf(v.dept) });
    rec.setValue({ fieldId: 'class', value: idOf(v.cls) });
    rec.setValue({ fieldId: 'location', value: idOf(v.location) });
    if (type === 'Motor') trySet(rec, F.vehicle, idOf(v.vehicle));
    trySet(rec, F.plan, idOf(v.plan));
    trySet(rec, F.createdBy, idOf(userId));

    // Only the form's lines: drop any NetSuite brought in from the opportunity.
    for (let i = rec.getLineCount({ sublistId: 'item' }) - 1; i >= 0; i--) {
      try { rec.removeLine({ sublistId: 'item', line: i }); } catch (e) { break; }
    }
    addLines(rec, lines);

    const id = rec.save({ enableSourcing: true, ignoreMandatoryFields: true });
    const row = run('SELECT tranid FROM transaction WHERE id = ?', [id])[0] || {};
    return { id: String(id), tranid: row.tranid || String(id) };
  }

  return { formOptions, links, create };
});
