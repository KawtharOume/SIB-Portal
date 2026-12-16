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

  // A transaction's status as the portal's script reads it can be 'A' or 'Opprtnty:A'; its text
  // ("Opportunity : In Progress", "Specification Slip : Won") reads the same everywhere.
  const stCode = (code) => str(code).split(':').pop().trim();
  const stText = (text) => str(text).replace(/^.*:\s*/, '');
  const oppOpen = r => !/closed/i.test(str(r.sttext)) && ['C', 'D'].indexOf(stCode(r.st)) === -1;   // In Progress, Issued Quotation
  const slipWon = r => /won/i.test(str(r.sttext)) || stCode(r.st) === 'B';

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
        "SELECT t.id, t.tranid, BUILTIN.DF(t.entity) AS vendor FROM transaction t JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'" +
        " WHERE t.type = 'VendBill' AND tl.subsidiary = ? ORDER BY t.id DESC",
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
    // Items NetSuite no longer sells (inactive, e.g. Specification Sheet) can't go on a quotation: left out, and named.
    const ids = lines.map(l => idOf(l.itemId)).filter(x => x && x > 0);
    let inactive = {};
    if (ids.length) {
      try {
        run("SELECT id FROM item WHERE isinactive = 'T' AND id IN (" + ids.join(', ') + ')').forEach(r => { inactive[String(r.id)] = true; });
      } catch (e) { log.debug({ title: 'quotation: item check skipped', details: e.message }); }
    }
    const skipped = lines.filter(l => inactive[l.itemId]).map(l => l.item || l.itemId);
    return { values: v, names: names, lines: lines.filter(l => !inactive[l.itemId]), skipped: skipped };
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
      const ent = idOf(q.entity);
      if (!ent) throw new Error('Pick the lead/prospect again.');
      // As NetSuite's Opportunity field on a quotation: only open opportunities (In Progress), oldest first.
      const all = run(
        "SELECT t.id, t.tranid, t.status AS st, BUILTIN.DF(t.status) AS sttext, BUILTIN.DF(t.entitystatus) AS status, BUILTIN.DF(t." + F.type + ") AS typ, BUILTIN.DF(t." + F.policyClass + ") AS pclass" +
        " FROM transaction t WHERE t.type = 'Opprtnty' AND t.entity = ?" +
        ' AND EXISTS (SELECT 1 FROM customer c WHERE c.id = t.entity AND c.subsidiary = ?) ORDER BY t.id', [ent, SIB_SUBSIDIARY]);
      out.opps = all.filter(oppOpen)
        .map(r => ({ id: r.tranid, name: r.tranid + [r.pclass, r.status].filter(Boolean).map(x => ' · ' + x).join(''), type: r.typ || '' }));
      // The closed ones, so the form can say why they aren't offered.
      out.closedOpps = all.filter(r => !oppOpen(r)).map(r => ({ id: r.tranid, status: stText(r.sttext) || r.status || 'Closed' }));
    }
    if (q.opportunity) {
      const oppId = findOpp(q.opportunity);
      if (!oppId) throw new Error('Opportunity ' + q.opportunity + ' was not found.');
      out.specs = run(
        "SELECT t.tranid, (SELECT NVL(e.altname, e.entityid) FROM entity e WHERE e.id = t.custbody_itbs_ins_pls_insurer) AS insurer, BUILTIN.DF(t.status) AS sttext, t.status AS st," +
        " (SELECT MAX(e.tranid) FROM transaction e WHERE e.type = 'Estimate' AND e.voided = 'F' AND e." + F.spec + " = t.id) AS quoted FROM transaction t" +
        " WHERE t.recordtype = '" + SPEC + "' AND t." + F.opportunity + ' = ? ORDER BY t.id DESC', [oppId])
        // Every slip made from the opportunity; the one picked is set Won when the quotation is saved.
        // A slip already on a quotation can't be quoted again (usable: false).
        .map(r => ({ id: r.tranid, name: r.tranid + [r.insurer, stText(r.sttext)].filter(Boolean).map(x => ' · ' + x).join(''),
          won: slipWon(r), usable: !r.quoted, quoted: r.quoted || '', status: stText(r.sttext) }));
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
    // What each pick brought, in the script log (checked from NetSuite when a list looks wrong).
    log.audit({ title: 'quotation links', details: JSON.stringify({ ask: q, opps: out.opps && out.opps.map(o => o.id), specs: out.specs && out.specs.map(o => o.id) }) });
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
  /**
   * The slip a quotation is raised from must be Won (NetSuite's field only takes a Won slip):
   * set it Won here, as "Set Status Won" on the slip does - it needs its insurer.
   */
  function markSlipWon(specId, specNo) {
    const slip = record.load({ type: SPEC, id: specId, isDynamic: true });
    if (!slip.getValue('custbody_itbs_ins_pls_insurer')) throw new Error('Choose the insurer on specification slip ' + specNo + ' first: it is set Won with the quotation.');
    slip.setValue({ fieldId: 'transtatus', value: 'B' });
    slip.save({ enableSourcing: true, ignoreMandatoryFields: true });
  }

  function create(v, lines, userId, canSetWon) {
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
    const specSt = run('SELECT BUILTIN.DF(status) AS sttext, status AS st FROM transaction WHERE id = ?', [specId])[0] || {};
    const quoted = run("SELECT MAX(tranid) AS no FROM transaction WHERE type = 'Estimate' AND voided = 'F' AND " + F.spec + ' = ?', [specId])[0] || {};
    if (quoted.no) throw new Error('Specification slip ' + v.spec + ' is already on quotation ' + quoted.no + '.');
    if (!slipWon(specSt)) {
      if (!canSetWon) throw new Error('Specification slip ' + v.spec + ' is ' + stText(specSt.sttext) + ' and your role can\'t set slips Won. Ask for it to be set Won first.');
      markSlipWon(specId, v.spec);
    }

    const rec = record.create({ type: record.Type.ESTIMATE, isDynamic: true, defaultValues: { customform: FORM[type] } });
    rec.setValue({ fieldId: 'entity', value: sibEntity(v.entity) });
    trySet(rec, 'subsidiary', SIB_SUBSIDIARY);
    // The slip goes in straight after the customer (as Create Quotation on the slip does): the field
    // takes any transaction, and NetSuite narrows what it accepts as the other fields are filled in.
    // If it still refuses here, it is written on the saved quotation below.
    let specLater = false;
    try { rec.setValue({ fieldId: F.spec, value: specId }); }
    catch (e) { specLater = true; log.audit({ title: 'quotation: spec slip set after save', details: e.message }); }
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

    if (!specLater && Number(rec.getValue({ fieldId: F.spec })) !== specId) specLater = true;   // cleared by sourcing
    const id = rec.save({ enableSourcing: true, ignoreMandatoryFields: true });
    if (specLater) {
      try { record.submitFields({ type: record.Type.ESTIMATE, id: id, values: { [F.spec]: specId }, options: { enableSourcing: false, ignoreMandatoryFields: true } }); }
      catch (e) { log.error({ title: 'quotation ' + id + ': spec slip ' + specId + ' not linked', details: e.message }); }
    }
    const row = run('SELECT tranid FROM transaction WHERE id = ?', [id])[0] || {};
    return { id: String(id), tranid: row.tranid || String(id) };
  }

  return { formOptions, links, create };
});
