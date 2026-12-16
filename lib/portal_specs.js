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
    'Date of Issue of Licence': 'custbody_itbs_sib_doi_license'
  };
  // Dropdowns on the form, read from NetSuite's own field (same list as NetSuite shows).
  const SELECTS = ['Class', 'Status', 'Posting Period', 'Insurance Type', 'Financial Institutions', 'Plan', 'Claim History',
    'Sales Rep', 'Partner', 'Subsidiary', 'Department', 'Location'];

  const iso = d => (d instanceof Date ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : '');

  /** The New spec slip form's dropdowns, keyed by form label: [{id, name}]. */
  function formOptions() {
    const rec = record.create({ type: TYPE, isDynamic: true });
    const out = {};
    SELECTS.forEach(label => {
      try {
        out[label] = rec.getField({ fieldId: FORM_FIELDS[label] }).getSelectOptions()
          .filter(o => o.value !== '' && o.value !== null).map(o => ({ id: String(o.value), name: o.text }));
      } catch (e) { out[label] = []; log.debug({ title: 'spec form list not read: ' + label, details: e.message }); }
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

    const lines = [];
    const n = opp.getLineCount({ sublistId: 'item' });
    for (let i = 0; i < n; i++) {
      const g = f => { try { return opp.getSublistValue({ sublistId: 'item', fieldId: f, line: i }); } catch (e) { return ''; } };
      const t = f => { try { return str(opp.getSublistText({ sublistId: 'item', fieldId: f, line: i })); } catch (e) { return ''; } };
      lines.push({ itemId: str(g('item')), item: t('item'), code: t('item'), description: str(g('description')),
        qty: str(g('quantity')), rate: str(g('rate')), amount: str(g('amount')), tax: str(g('taxcode')) });
    }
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
      if (idOf(l.taxCode)) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode', value: idOf(l.taxCode) });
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
    if (missing.length) throw new Error('Please fill in: ' + missing.join(', ') + '.');
    if (date(v.endDate) < date(v.startDate)) throw new Error('The end date is before the start date.');

    const oppId = findOpp(v.opportunity);
    if (!oppId) throw new Error('Opportunity ' + v.opportunity + ' was not found.');
    const opp = record.load({ type: record.Type.OPPORTUNITY, id: oppId });

    const rec = record.create({ type: TYPE, isDynamic: true });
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
    const more = v.fields || {};
    Object.keys(more).forEach(label => {
      const fid = FORM_FIELDS[label];
      let x = more[label];
      if (!fid || x === '' || x === null || x === undefined) return;
      if (label === 'Fleet') x = x === true || x === 'T' || x === 'true';
      else if (/^Date of/.test(label)) x = date(x);
      else if (/Rate$|^Brokerage/.test(label)) x = num(x);
      else if (SELECTS.indexOf(label) !== -1 || label === 'Vehicle') { if (!idOf(x)) return; x = idOf(x); }
      else x = String(x).slice(0, 300);
      trySet(rec, fid, x);
    });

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

  /** A saved slip's editable fields, and the insurer list for the dropdown. */
  function editData(tranid) {
    const id = findSlip(tranid);
    if (!id) throw new Error('Specification slip ' + tranid + ' was not found.');
    const rec = record.load({ type: TYPE, id: id });
    const get = f => { try { return rec.getValue(f); } catch (e) { return ''; } };
    const iso = d => (d instanceof Date ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : '');
    let insurers = [];
    try { insurers = insurerOptions(); } catch (e) { log.error({ title: 'portal_specs insurers failed', details: e }); }
    return {
      values: {
        insurer: str(get(F.insurer)), premium: str(get(F.premium)), sumInsured: str(get(F.sumInsured)),
        startDate: iso(get('startdate')), endDate: iso(get('enddate')), memo: str(get('memo'))
      },
      lists: { insurer: insurers }
    };
  }

  function update(tranid, values) {
    const id = findSlip(tranid);
    if (!id) throw new Error('Specification slip ' + tranid + ' was not found.');
    values = values || {};
    if ('insurer' in values && !idOf(values.insurer)) throw new Error('Insurer is required.');
    if (date(values.startDate) && date(values.endDate) && date(values.endDate) < date(values.startDate)) throw new Error('The end date is before the start date.');
    const rec = record.load({ type: TYPE, id: id });
    if ('insurer' in values) rec.setValue({ fieldId: F.insurer, value: idOf(values.insurer) });
    if ('premium' in values) trySet(rec, F.premium, num(values.premium));
    if ('sumInsured' in values) trySet(rec, F.sumInsured, num(values.sumInsured));
    if ('startDate' in values) trySet(rec, 'startdate', date(values.startDate));
    if ('endDate' in values) trySet(rec, 'enddate', date(values.endDate));
    if ('memo' in values) { try { rec.setValue({ fieldId: 'memo', value: str(values.memo).slice(0, 999) }); } catch (e) { /* no memo */ } }
    rec.save({ enableSourcing: true, ignoreMandatoryFields: true });
    return { id: String(id) };
  }

  return { insurerOptions, formOptions, fromOpportunity, create, editData, update };
});
