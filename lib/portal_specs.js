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

  return { insurerOptions, create, editData, update };
});
