/**
 * Specification slips for the portal: the insurer list, creating a slip
 * from the New spec slip form (with its premium lines), and editing a saved
 * slip's insurer, amounts, dates and memo. Slips and opportunities are always
 * looked up by their number here, never by an internal id from the browser.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  const TYPE = 'customsale_itbs_ins_specif_slip';
  const SIB_SUBSIDIARY = 11;
  const F = {
    opportunity: 'custbody_itbs_ins_pls_opportunity',
    insurer: 'custbody_itbs_ins_pls_insurer',
    premium: 'custbody_itbs_ins_pls_premium',
    sumInsured: 'custbody_itbs_ins_pls_sum_insured',
    vehicle: 'custbody_itbs_ins_opportunity_vehicle',
    type: 'custbody_itbs_ins_type_motor_non_motor',
    policyClass: 'custbody_itbs_ins_policy_class'
  };

  const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  const str = v => (v === null || v === undefined ? '' : String(v));
  const idOf = v => (/^\d+$/.test(str(v).trim()) ? Number(v) : null);
  const num = v => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  };
  const date = v => {
    const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  };

  /** Sets a field the slip may not have on its form (e.g. the period dates) without failing the save. */
  function trySet(rec, fieldId, value) {
    if (value === null || value === undefined || value === '') return;
    try { rec.setValue({ fieldId: fieldId, value: value }); }
    catch (e) { log.debug({ title: 'spec slip field skipped: ' + fieldId, details: e.message }); }
  }

  /**
   * Form label -> slip field id, for everything on NetSuite's Specification
   * Slip form the portal fills in. Select fields carry NetSuite ids.
   */
  const FORM_FIELDS = {
    'Fleet': 'custbody_itbs_ins_fleet', 'Class': 'class', 'Status': 'transtatus', 'Posting Period': 'postingperiod',
    'Memo': 'memo', 'Insurance Type': 'custbody_itbs_insurance_type', 'Expiry Insurer Name': 'custbody_itbs_ins_expiry_insurer',
    'Financial Institutions': 'custbody_itbs_ins_financial_institutio', 'Vehicle': F.vehicle, 'RTO Num': 'custbody_itbs_ins_pls_rto_num',
    'Plan': 'custbody_itbs_ins_pls_insurance_plan_c', 'Brokerage Commission': 'custbody_itbs_ins_pls_brokerage_comm',
    'Claim History': 'custbody_itbs_ins_pls_claim_history', 'Fleet Rate': 'custbody_itbs_ins_pls_fleet_rate',
    'Fleet Minimum Rate': 'custbody_itbs_ins_pls_fleet_min_rate', 'Sales Rep': 'salesrep', 'Partner': 'partner',
    'Subsidiary': 'subsidiary', 'Department': 'department', 'Location': 'location',
    'Driver Name': 'custbody_itbs_sib_name_driver', 'Occupation': 'custbody_itbs_sib_occupation_driver',
    'Date of Birth': 'custbody_itbs_sib_dob_driver', 'Driver Licence Number': 'custbody_itbs_sib_license_driver',
    'Date of Issue of Licence': 'custbody_itbs_sib_doi_license',
    // Non-Motor form
    'PO #': 'otherrefnum', 'Zone': 'custbody_itbs_ins_zone', 'Situation to be insured': 'custbody_itbs_ins_situation_to_be_insu',
    'Use of premises': 'custbody_itbs_ins_use_of_premises', 'Year of Construction': 'custbody_itbs_ins_year_of_construction',
    'Others': 'custbody_itbs_ins_others', 'Perils Insured': 'custbody_itbs_ins_peril_insured',
    'Contruction Type & Surroundings': 'custbody_itbs_ins_mixed_construction', 'Security Measures': 'custbody_itbs_ins_security_measures'
  };
  // NetSuite's own custom forms for the slip: a Non-Motor slip must be saved on the Non-Motor form, or its fields are dropped.
  const FORM_ID = { 'Motor': 290, 'Non-Motor': 291 };
  // Multiple-select fields (values are lists of NetSuite ids).
  const MULTIS = ['Perils Insured', 'Contruction Type & Surroundings', 'Security Measures'];
  // Required on the Non-Motor form.
  const NON_MOTOR_REQUIRED = ['Zone', 'Situation to be insured'];
  // Dropdowns on the form, read from NetSuite's own field (same list as NetSuite shows).
  const SELECTS = ['Class', 'Status', 'Posting Period', 'Insurance Type', 'Financial Institutions', 'Plan', 'Claim History',
    'Sales Rep', 'Partner', 'Subsidiary', 'Department', 'Location', 'Zone'];

  const iso = d => (d instanceof Date ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : '');

  /** A new slip on NetSuite's form for its type (Motor / Non-Motor). The form is set first: it decides which fields exist. */
  function newSlip(type) {
    const rec = record.create({ type: TYPE, isDynamic: true });
    try { rec.setValue({ fieldId: 'customform', value: FORM_ID[type] || FORM_ID.Motor }); }
    catch (e) { log.debug({ title: 'spec slip form not set', details: e.message }); }
    return rec;
  }

  /** Sets the form's fields by label (selects carry NetSuite ids, multi-selects lists of ids). An empty value clears the field when clear is true. */
  function setFields(rec, fields, clear) {
    Object.keys(fields || {}).forEach(label => {
      const fid = FORM_FIELDS[label];
      let x = fields[label];
      if (!fid) return;
      const empty = x === '' || x === null || x === undefined || (Array.isArray(x) && !x.length);
      if (empty) {
        if (clear && label !== 'Subsidiary' && label !== 'Posting Period' && label !== 'Status') {
          try { rec.setValue({ fieldId: fid, value: MULTIS.indexOf(label) !== -1 ? [] : (label === 'Fleet' ? false : '') }); }
          catch (e) { log.debug({ title: 'spec slip field not cleared: ' + fid, details: e.message }); }
        }
        return;
      }
      if (label === 'Fleet') x = x === true || x === 'T' || x === 'true';
      else if (/^Date of/.test(label)) x = date(x);
      else if (/Rate$|^Brokerage/.test(label)) x = num(x);
      else if (MULTIS.indexOf(label) !== -1) { x = (Array.isArray(x) ? x : String(x).split(',')).map(idOf).filter(Boolean); if (!x.length) return; }
      else if (SELECTS.indexOf(label) !== -1 || label === 'Vehicle') { if (!idOf(x)) return; x = idOf(x); }
      else x = String(x).slice(0, 300);
      trySet(rec, fid, x);
    });
  }

  /** A record's item lines as the form shows them (no tax: spec slips carry none). */
  function linesOf(rec) {
    const out = [];
    const n = rec.getLineCount({ sublistId: 'item' });
    for (let i = 0; i < n; i++) {
      const g = f => { try { return rec.getSublistValue({ sublistId: 'item', fieldId: f, line: i }); } catch (e) { return ''; } };
      const t = f => { try { return str(rec.getSublistText({ sublistId: 'item', fieldId: f, line: i })); } catch (e) { return ''; } };
      if (!idOf(g('item'))) continue;
      out.push({ itemId: str(g('item')), item: t('item'), code: t('item'), description: str(g('description')),
        qty: str(Math.abs(Number(g('quantity')) || 0) || ''), rate: str(g('rate')), amount: str(g('amount')),
        relatedItem: t('custcol_itbs_related_item'), relatedItemId: str(g('custcol_itbs_related_item')) });
    }
    return out;
  }

  /** Related item for each item (NetSuite fills the line's Related Item from it). */
  function relatedItems(ids) {
    ids = (ids || []).map(idOf).filter(Boolean);
    if (!ids.length) return {};
    const out = {};
    try {
      run('SELECT i.id, i.custitem_itbs_related_item AS rel, BUILTIN.DF(i.custitem_itbs_related_item) AS reln FROM item i WHERE i.id IN (' + ids.join(',') + ')')
        .forEach(r => { if (r.rel) out[String(r.id)] = { id: String(r.rel), name: r.reln || '' }; });
    } catch (e) { log.debug({ title: 'spec slip related items not read', details: e.message }); }
    return out;
  }

  /** The New spec slip form's dropdowns, keyed by form label: [{id, name}]. */
  function formOptions() {
    // Each list is read from the form it sits on (Zone and the multi-selects are only on the Non-Motor form).
    const recs = [newSlip('Motor'), newSlip('Non-Motor')];
    const out = {};
    SELECTS.concat(MULTIS).forEach(label => {
      out[label] = [];
      for (let i = 0; i < recs.length && !out[label].length; i++) {
        try {
          const fld = recs[i].getField({ fieldId: FORM_FIELDS[label] });
          if (fld) out[label] = fld.getSelectOptions().filter(o => o.value !== '' && o.value !== null).map(o => ({ id: String(o.value), name: o.text }));
        } catch (e) { log.debug({ title: 'spec form list not read: ' + label, details: e.message }); }
      }
    });
    try { out.Insurer = insurerOptions(); } catch (e) { out.Insurer = []; }
    return out;
  }

  /**
   * What the New spec slip form takes from an opportunity, as NetSuite's
   * Create Specification does: customer, type, class, sales rep, department,
   * location, vehicle, driver (opportunity first, else the customer) and the
   * item lines. Every value is editable on the form.
   */
  function fromOpportunity(tranid) {
    const oppId = findOpp(tranid);
    if (!oppId) throw new Error('Opportunity ' + tranid + ' was not found.');
    const opp = record.load({ type: record.Type.OPPORTUNITY, id: oppId });
    const val = f => { try { return opp.getValue(f); } catch (e) { return ''; } };
    const txt = f => { try { return str(opp.getText(f)); } catch (e) { return ''; } };
    const values = {}, names = {};
    const put = (label, id, name) => { if (id === '' || id === null || id === undefined) return; values[label] = String(id); if (name) names[label] = name; };
    put('Customer', val('entity'), txt('entity'));
    values.customerId = str(val('entity'));
    values.Type = /non/i.test(txt(F.type)) ? 'Non-Motor' : 'Motor';
    if (val('custbody_itbs_ins_fleet') === true) values.Fleet = true;
    put('Class', val('class'), txt('class'));
    put('Sales Rep', val('salesrep'), txt('salesrep'));
    put('Partner', val('partner'), txt('partner'));
    put('Subsidiary', val('subsidiary') || SIB_SUBSIDIARY, txt('subsidiary'));
    put('Department', val('department'), txt('department'));
    put('Location', val('location'), txt('location'));
    put('Vehicle', val(F.vehicle), txt(F.vehicle));
    put('Insurance Type', val('custbody_itbs_insurance_type'), txt('custbody_itbs_insurance_type'));
    put('Plan', val('custbody_itbs_ins_pls_insurance_plan_c'), txt('custbody_itbs_ins_pls_insurance_plan_c'));

    // Vehicle and sum insured: the opportunity's first insured vehicle when the field is empty.
    try {
      const v = run('SELECT id, NVL(custrecord_itbs_ins_pol_veh_reg_num, name) AS name, custrecord_itbs_ins_veh_sum_insured AS si FROM customrecord_itbs_ins_vehicles' +
        ' WHERE custrecord_itbs_ins_vehicle_opportunity = ? ORDER BY id', [oppId])[0];
      if (v) { if (!values.Vehicle) put('Vehicle', v.id, v.name); if (v.si !== null && v.si !== undefined && v.si !== '') values['Sum Insured'] = String(v.si); }
    } catch (e) { log.debug({ title: 'spec form: vehicle not read', details: e.message }); }

    // Driver details: the opportunity's own driver fields, else the customer.
    ['Driver Name', 'Occupation', 'Driver Licence Number'].forEach(l => { const x = val(FORM_FIELDS[l]); if (x) values[l] = str(x); });
    ['Date of Birth', 'Date of Issue of Licence'].forEach(l => { const x = val(FORM_FIELDS[l]); if (x instanceof Date) values[l] = iso(x); });
    if (values.customerId && (!values['Driver Name'] || !values.Occupation || !values['Date of Birth'])) {
      try {
        const c = run("SELECT NVL(TRIM(c.firstname || ' ' || c.lastname), c.altname) AS name, BUILTIN.DF(c.custentity_itbs_ins_occupation) AS occ, " +
          "TO_CHAR(c.custentity_itbs_dob, 'YYYY-MM-DD') AS dob FROM customer c WHERE c.id = ?", [Number(values.customerId)])[0] || {};
        if (!values['Driver Name'] && c.name) values['Driver Name'] = c.name;
        if (!values.Occupation && c.occ) values.Occupation = c.occ;
        if (!values['Date of Birth'] && c.dob) values['Date of Birth'] = c.dob;
      } catch (e) { log.debug({ title: 'spec form: customer driver not read', details: e.message }); }
    }

    const lines = linesOf(opp);
    const rel = relatedItems(lines.map(l => l.itemId));
    lines.forEach(l => { if (!l.relatedItemId && rel[l.itemId]) { l.relatedItemId = rel[l.itemId].id; l.relatedItem = rel[l.itemId].name; } });
    return { values, names, lines };
  }

  /** Insurers SIB has used on specification slips, A to Z. */
  function insurerOptions() {
    return run(
      'SELECT e.id, NVL(e.altname, e.entityid) AS name FROM entity e WHERE e.id IN ' +
      "(SELECT t." + F.insurer + " FROM transaction t WHERE t.recordtype = '" + TYPE + "' AND t." + F.insurer + ' IS NOT NULL)' +
      ' ORDER BY NVL(e.altname, e.entityid)').map(r => ({ id: String(r.id), name: r.name }));
  }

  function findOpp(tranid) {
    const rows = run('SELECT id FROM transaction WHERE type = \'Opprtnty\' AND tranid = ?', [str(tranid)]);
    return rows.length ? Number(rows[0].id) : null;
  }

  function findSlip(tranid) {
    const rows = run("SELECT id FROM transaction WHERE recordtype = '" + TYPE + "' AND tranid = ?", [str(tranid)]);
    return rows.length ? Number(rows[0].id) : null;
  }

  function addLines(rec, lines) {
    (lines || []).forEach((l, i) => {
      if (!idOf(l.itemId)) return;
      rec.selectNewLine({ sublistId: 'item' });
      rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: idOf(l.itemId) });
      if (num(l.qty) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: num(l.qty) });
      if (l.description) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'description', value: String(l.description).slice(0, 999) });
      if (num(l.rate) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: num(l.rate) });
      if (num(l.amount) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: num(l.amount) });
      if (idOf(l.relatedItemId)) {
        try { rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'custcol_itbs_related_item', value: idOf(l.relatedItemId) }); }
        catch (e) { log.debug({ title: 'spec slip related item not set', details: e.message }); }
      }
      try { rec.commitLine({ sublistId: 'item' }); }
      catch (err) { throw new Error('Line ' + (i + 1) + ': ' + (err.message || err)); }
    });
  }

  /**
   * New spec slip from the portal form. The opportunity is required: the
   * customer, subsidiary, class, department, location, type and policy class
   * come from it (as NetSuite's own Create Specification does), unless the
   * form chose a different customer. With no lines on the form, the
   * opportunity's item lines are copied.
   */
  function create(v, lines) {
    v = v || {};
    const missing = [];
    if (!str(v.opportunity).trim()) missing.push('Opportunity');
    if (!idOf(v.insurer)) missing.push('Insurer');
    if (!date(v.startDate)) missing.push('Period of Insurance Start Date');
    if (!date(v.endDate)) missing.push('Period of Insurance End Date');
    if (v.type === 'Non-Motor') NON_MOTOR_REQUIRED.forEach(l => { if (!str((v.fields || {})[l]).trim()) missing.push(l); });
    if (missing.length) throw new Error('Please fill in: ' + missing.join(', ') + '.');
    if (date(v.endDate) < date(v.startDate)) throw new Error('The end date is before the start date.');

    const oppId = findOpp(v.opportunity);
    if (!oppId) throw new Error('Opportunity ' + v.opportunity + ' was not found.');
    const opp = record.load({ type: record.Type.OPPORTUNITY, id: oppId });

    const slipType = v.type === 'Non-Motor' || (v.type !== 'Motor' && /non/i.test(str(opp.getText({ fieldId: F.type })))) ? 'Non-Motor' : 'Motor';
    const rec = newSlip(slipType);
    rec.setValue({ fieldId: 'entity', value: idOf(v.customerId) || opp.getValue('entity') });
    trySet(rec, 'subsidiary', opp.getValue('subsidiary') || SIB_SUBSIDIARY);
    ['department', 'class', 'location', F.type, F.policyClass, F.vehicle].forEach(f => {
      let val = null;
      try { val = opp.getValue(f); } catch (e) { val = null; }
      trySet(rec, f, val);
    });
    // Type picked on the form, when it differs from the opportunity's: match it by its name in the list.
    if ((v.type === 'Motor' || v.type === 'Non-Motor') && str(rec.getText({ fieldId: F.type })) !== v.type) {
      try {
        const opt = rec.getField({ fieldId: F.type }).getSelectOptions().filter(o => o.text === v.type)[0];
        if (opt) trySet(rec, F.type, opt.value);
      } catch (e) { log.debug({ title: 'spec slip type not set', details: e.message }); }
    }
    rec.setValue({ fieldId: F.opportunity, value: oppId });
    rec.setValue({ fieldId: F.insurer, value: idOf(v.insurer) });
    trySet(rec, 'trandate', date(v.date) || new Date());
    trySet(rec, 'startdate', date(v.startDate));
    trySet(rec, 'enddate', date(v.endDate));
    if (num(v.premium) !== null) trySet(rec, F.premium, num(v.premium));
    if (num(v.sumInsured) !== null) trySet(rec, F.sumInsured, num(v.sumInsured));
    if (v.memo) trySet(rec, 'memo', String(v.memo).slice(0, 999));
    // Everything else on the form, by label (selects carry NetSuite ids; edited values win over the opportunity's).
    setFields(rec, v.fields, false);

    if ((lines || []).some(l => idOf(l.itemId))) addLines(rec, lines);
    else {
      const n = opp.getLineCount({ sublistId: 'item' });
      const copied = [];
      for (let i = 0; i < n; i++) {
        copied.push({
          itemId: opp.getSublistValue({ sublistId: 'item', fieldId: 'item', line: i }),
          qty: opp.getSublistValue({ sublistId: 'item', fieldId: 'quantity', line: i }),
          rate: opp.getSublistValue({ sublistId: 'item', fieldId: 'rate', line: i }),
          amount: opp.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i }),
          description: opp.getSublistValue({ sublistId: 'item', fieldId: 'description', line: i })
        });
      }
      addLines(rec, copied);
    }

    const id = rec.save({ enableSourcing: true, ignoreMandatoryFields: true });
    const row = run('SELECT tranid FROM transaction WHERE id = ?', [id])[0] || {};
    return { id: String(id), tranid: row.tranid || String(id) };
  }

  /**
   * A saved slip as the form shows it, so Edit opens the same form as New with
   * every field filled in: values by form label (selects as NetSuite ids,
   * with their names), the item lines and the type.
   */
  function editData(tranid) {
    const id = findSlip(tranid);
    if (!id) throw new Error('Specification slip ' + tranid + ' was not found.');
    const rec = record.load({ type: TYPE, id: id });
    const get = f => { try { return rec.getValue(f); } catch (e) { return ''; } };
    const txt = f => { try { const t = rec.getText(f); return Array.isArray(t) ? t.join(', ') : str(t); } catch (e) { return ''; } };
    const values = {}, names = {};
    let type = /non/i.test(txt(F.type)) ? 'Non-Motor' : 'Motor';
    if (Number(get('customform')) === FORM_ID['Non-Motor']) type = 'Non-Motor';
    Object.keys(FORM_FIELDS).forEach(label => {
      const fid = FORM_FIELDS[label];
      const x = get(fid);
      if (x === '' || x === null || x === undefined || (Array.isArray(x) && !x.length)) return;
      if (label === 'Fleet') { values[label] = x === true || x === 'T'; return; }
      if (x instanceof Date) { values[label] = iso(x); return; }
      if (Array.isArray(x)) { values[label] = x.map(String).join(','); return; }
      values[label] = str(x);
      if (SELECTS.indexOf(label) !== -1 || label === 'Vehicle') { const t = txt(fid); if (t) names[label] = t; }
    });
    values.Customer = txt('entity'); values.customerId = str(get('entity'));
    values.Insurer = txt(F.insurer); values.insurerId = str(get(F.insurer));
    const oppId = get(F.opportunity);
    if (oppId) { const o = run('SELECT tranid FROM transaction WHERE id = ?', [Number(oppId)])[0]; values.Opportunity = (o && o.tranid) || ''; }
    values.Date = iso(get('trandate'));
    values['Period of Insurance Start Date'] = iso(get('startdate'));
    values['Period of Insurance End Date'] = iso(get('enddate'));
    values.Premium = str(get(F.premium)); values['Sum Insured'] = str(get(F.sumInsured));
    values.Memo = str(get('memo'));
    values.Type = type;
    return { values, names, lines: linesOf(rec) };
  }

  /**
   * Saves the Edit form: the same values as New (by label) and, when sent,
   * the item lines, which replace the slip's lines.
   */
  function update(tranid, v, lines) {
    const id = findSlip(tranid);
    if (!id) throw new Error('Specification slip ' + tranid + ' was not found.');
    v = v || {};
    if ('insurer' in v && !idOf(v.insurer)) throw new Error('Insurer is required.');
    if (date(v.startDate) && date(v.endDate) && date(v.endDate) < date(v.startDate)) throw new Error('The end date is before the start date.');
    const rec = record.load({ type: TYPE, id: id, isDynamic: true });
    const nonMotor = Number(rec.getValue('customform')) === FORM_ID['Non-Motor'];
    if (nonMotor && v.fields) {
      const missing = NON_MOTOR_REQUIRED.filter(l => !str(v.fields[l]).trim());
      if (missing.length) throw new Error('Please fill in: ' + missing.join(', ') + '.');
    }
    if (idOf(v.customerId)) trySet(rec, 'entity', idOf(v.customerId));
    if ('insurer' in v) rec.setValue({ fieldId: F.insurer, value: idOf(v.insurer) });
    if ('date' in v) trySet(rec, 'trandate', date(v.date));
    if ('startDate' in v) trySet(rec, 'startdate', date(v.startDate));
    if ('endDate' in v) trySet(rec, 'enddate', date(v.endDate));
    if ('premium' in v) { try { rec.setValue({ fieldId: F.premium, value: num(v.premium) }); } catch (e) { /* not on form */ } }
    if ('sumInsured' in v) { try { rec.setValue({ fieldId: F.sumInsured, value: num(v.sumInsured) }); } catch (e) { /* not on form */ } }
    if ('memo' in v) { try { rec.setValue({ fieldId: 'memo', value: str(v.memo).slice(0, 999) }); } catch (e) { /* no memo */ } }
    if (v.fields) setFields(rec, v.fields, true);
    if (Array.isArray(lines)) {
      for (let i = rec.getLineCount({ sublistId: 'item' }) - 1; i >= 0; i--) rec.removeLine({ sublistId: 'item', line: i });
      addLines(rec, lines);
    }
    rec.save({ enableSourcing: true, ignoreMandatoryFields: true });
    return { id: String(id) };
  }

  return { insurerOptions, formOptions, fromOpportunity, create, editData, update };
});
