/**
 * Cover details and endorsement fleet details (A6) - the portal's copy of
 * the ITBS pop-ups NetSuite shows on the create forms:
 *
 *  - Specification slip "Add Cover Details"
 *      itbs_ue_specification_slip.js + itbs_cs_specification_slip.js
 *      Pick a Policy Type (filtered by the slip's financial class) and a
 *      Cover Type; the matching covers are listed; sum insured / premium per
 *      cover become Specification Covers lines on the slip.
 *  - Endorsement "Add Cover Details"
 *      _itbs_endorsement_cover_detail_function.js + _itbs_ue_updateCoverDetails.js
 *      Starts from the covers on the policy's specification slip; the user
 *      removes, edits and adds covers; they are saved as Endorsement Cover
 *      Details lines, and the specification slip is brought in line (changed
 *      covers updated, new ones added, removed ones made inactive).
 *  - Endorsement "Set Endorsement Fleet Details"
 *      setFleetDetailsFunction.js
 *      Pick a fleet (from the endorsement) and a vehicle in it; new sum
 *      insured, registration, colour, engine number, cubic capacity, sold;
 *      saved as an Endorsement Fleet Details line.
 *
 * NetSuite only offers these pop-ups while the record is being created. The
 * portal creates specification slips without covers, so here they work on
 * the saved record: a slip's covers can be changed while it is open, an
 * endorsement's covers can be set once (as on NetSuite's create form), and
 * fleet lines can be added.
 *
 * Callers (the data Suitelet) check the role and the record's scope first.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/record', 'N/query', 'N/search', 'N/log'], (record, query, search, log) => {

  const SLIP = 'customsale_itbs_ins_specif_slip';
  const SLIP_COVER = 'customrecord_itbs_ins_specf_covers';
  const ENDO = 'customrecord_itbs_ins_endorsement';
  const ENDO_COVER = 'customrecord_itbs_endorsement_cover_deta';
  const ENDO_FLEET = 'customrecord_itbs_ins_endorsement_fle_de';

  // Spec slip form -> financial class, as in itbs_ue_specification_slip.js.
  const CLASS_FOR_FORM = { 290: 21, 291: 23, 293: 16, 294: 20, 295: 24, 296: 19, 330: 18 };

  const clean = v => String(v === undefined || v === null ? '' : v).trim();
  const isId = v => /^\d+$/.test(clean(v));
  const noCommas = v => clean(v).replace(/,/g, '');
  const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();

  function allRows(s) {
    const out = [];
    const paged = s.runPaged({ pageSize: 1000 });
    paged.pageRanges.forEach(r => paged.fetch({ index: r.index }).data.forEach(x => out.push(x)));
    return out;
  }

  /* ---------------- Lookups (the same searches as the ITBS scripts) ---------------- */

  function policyTypes(financialClass) {
    if (!isId(financialClass)) return [];
    return allRows(search.create({
      type: 'customrecord_itbs_ins_policy_type',
      filters: [['isinactive', 'is', 'F'], 'AND', ['custrecord_itbs_ins_fin_class_pol_type', 'anyof', String(financialClass)]],
      columns: ['name', 'custrecord_itbs_ins_pol_type_class']
    })).map(r => ({ id: String(r.id), name: r.getValue('name') }));
  }

  function coverTypes() {
    return allRows(search.create({
      type: 'customlist_itbs_ins_premium_type_lov', filters: [['isinactive', 'is', 'F']], columns: ['name']
    })).map(r => ({ id: String(r.id), name: r.getValue('name') }));
  }

  /** Covers for one policy type + cover type (fetchAndDisplayCoverDetails). */
  function covers(policyType, coverType) {
    if (!isId(policyType) || !isId(coverType)) throw new Error('Pick a policy type and a cover type.');
    return allRows(search.create({
      type: 'customrecord_itbs_ins_policy_plan_cover',
      filters: [['custrecord_itbs_ins_pol_cover_prem_type', 'anyof', String(coverType)], 'AND',
        ['custrecord_itbs_ins_policy_type_cover', 'anyof', String(policyType)]],
      columns: ['name']
    })).map(r => ({ id: String(r.id), name: r.getValue('name'), policyType: String(policyType), coverType: String(coverType) }));
  }

  /* ---------------- Current cover lines ---------------- */

  function slipCovers(slipId) {
    return run(
      'SELECT c.id, c.custrecord_itbs_ins_specf_covers AS cover, BUILTIN.DF(c.custrecord_itbs_ins_specf_covers) AS covername, ' +
      'c.custrecord_itbs_ins_specf_policy_type AS ptype, BUILTIN.DF(c.custrecord_itbs_ins_specf_policy_type) AS ptypename, ' +
      'c.custrecord_itbs_ins_specf_cover_type AS ctype, BUILTIN.DF(c.custrecord_itbs_ins_specf_cover_type) AS ctypename, ' +
      'c.custrecord_itbs_ins_specif_cover_details AS si, c.custrecord_itbs_ins_specif_premium AS prem ' +
      "FROM " + SLIP_COVER + " c WHERE c.custrecord_itbs_ins_specification = ? AND c.isinactive = 'F' ORDER BY c.id",
      [Number(slipId)]).map(r => ({
      line: String(r.id), cover: clean(r.cover), name: r.covername || '', policyType: clean(r.ptype), policyTypeName: r.ptypename || '',
      coverType: clean(r.ctype), coverTypeName: r.ctypename || '', sumInsured: noCommas(r.si), premium: noCommas(r.prem)
    }));
  }

  function endoCovers(endoId) {
    return run(
      'SELECT c.id, c.custrecord_itbs_endo_cover AS cover, BUILTIN.DF(c.custrecord_itbs_endo_cover) AS covername, ' +
      'c.custrecord_itbs_endo_policy_type AS ptype, BUILTIN.DF(c.custrecord_itbs_endo_policy_type) AS ptypename, ' +
      'c.custrecord_itbs_endo_cover_type AS ctype, BUILTIN.DF(c.custrecord_itbs_endo_cover_type) AS ctypename, ' +
      'c.custrecord_itbs_endo_sum_insured AS si, c.custrecord_itbs_endo_premium AS prem ' +
      'FROM ' + ENDO_COVER + ' c WHERE c.custrecord_itbs_ins_endor_id = ? ORDER BY c.id',
      [Number(endoId)]).map(r => ({
      line: String(r.id), cover: clean(r.cover), name: r.covername || '', policyType: clean(r.ptype), policyTypeName: r.ptypename || '',
      coverType: clean(r.ctype), coverTypeName: r.ctypename || '', sumInsured: noCommas(r.si), premium: noCommas(r.prem)
    }));
  }

  /** The endorsement's policy -> that policy's specification slip id. */
  function slipOfEndorsement(endo) {
    const policy = endo.getValue({ fieldId: 'custrecord_itbs_ins_policy_no' });
    if (!isId(policy)) return null;
    const r = run('SELECT custbody_itbs_specification_slip_ref AS slip FROM transaction WHERE id = ?', [Number(policy)]);
    return r.length && isId(r[0].slip) ? Number(r[0].slip) : null;
  }

  function slipClass(slip) {
    const form = Number(slip.getValue({ fieldId: 'customform' }));
    return CLASS_FOR_FORM[form] || slip.getValue({ fieldId: 'class' }) || '';
  }

  /**
   * What the pop-up needs: policy types, cover types and the current covers.
   * @param {'specs'|'endorsements'} resource
   * @param {Object} row portal_data row (nsid)
   */
  function options(resource, row) {
    if (resource === 'specs') {
      const slip = record.load({ type: SLIP, id: Number(row.nsid) });
      const fc = slipClass(slip);
      return { resource, financialClass: String(fc || ''), policyTypes: policyTypes(fc), coverTypes: coverTypes(),
        current: slipCovers(row.nsid), locked: false, note: '' };
    }
    if (resource === 'endorsements') {
      const endo = record.load({ type: ENDO, id: Number(row.nsid) });
      const fc = endo.getValue({ fieldId: 'custrecord_itbs_ins_class' });
      const own = endoCovers(row.nsid);
      const slipId = slipOfEndorsement(endo);
      const locked = own.length > 0;
      return { resource, financialClass: String(fc || ''), policyTypes: policyTypes(fc), coverTypes: coverTypes(),
        current: locked ? own : (slipId ? slipCovers(slipId) : []), locked,
        note: locked ? 'Cover details are already set on this endorsement. NetSuite only lets them be set once.'
          : slipId ? 'Starts from the covers on the policy\'s specification slip. Saving also updates that slip.'
            : 'The policy has no specification slip, so only the endorsement is saved.' };
    }
    throw new Error('Cover details are only on specification slips and endorsements.');
  }

  /** Clean the lines the browser sent: one per cover, numbers only. */
  function cleanLines(lines) {
    if (!Array.isArray(lines)) throw new Error('No cover lines were sent.');
    const seen = {};
    return lines.map(l => ({
      cover: clean(l.cover), policyType: clean(l.policyType), coverType: clean(l.coverType),
      sumInsured: noCommas(l.sumInsured), premium: noCommas(l.premium),
      // Text fields on the lines: saved as typed (SIB writes "8,600,000").
      siText: clean(l.sumInsured).slice(0, 300), premText: clean(l.premium).slice(0, 300)
    })).filter(l => {
      if (!isId(l.cover) || seen[l.cover]) return false;
      seen[l.cover] = true;
      if (l.sumInsured && isNaN(Number(l.sumInsured))) throw new Error('Sum insured must be a number.');
      if (l.premium && isNaN(Number(l.premium))) throw new Error('Premium must be a number.');
      return true;
    });
  }

  /**
   * Bring a slip's covers in line with `lines` (the _itbs_ue_updateCoverDetails
   * logic): changed covers updated, new ones added, missing ones made inactive.
   */
  function syncSlip(slipId, financialClass, lines) {
    const existing = slipCovers(slipId);
    const byCover = {};
    existing.forEach(e => { byCover[e.cover] = e; });
    let added = 0, changed = 0, removed = 0;
    lines.forEach(l => {
      const e = byCover[l.cover];
      if (e) {
        delete byCover[l.cover];
        if (e.sumInsured === l.sumInsured && e.premium === l.premium) return;
        record.submitFields({ type: SLIP_COVER, id: Number(e.line), values: {
          custrecord_itbs_ins_specif_cover_details: l.siText, custrecord_itbs_ins_specif_premium: l.premText } });
        changed++;
        return;
      }
      const c = record.create({ type: SLIP_COVER });
      c.setValue({ fieldId: 'custrecord_itbs_ins_specification', value: Number(slipId) });
      if (isId(financialClass)) c.setValue({ fieldId: 'custrecord_itbs_ins_spec_fin_class', value: Number(financialClass) });
      if (isId(l.policyType)) c.setValue({ fieldId: 'custrecord_itbs_ins_specf_policy_type', value: Number(l.policyType) });
      if (isId(l.coverType)) c.setValue({ fieldId: 'custrecord_itbs_ins_specf_cover_type', value: Number(l.coverType) });
      c.setValue({ fieldId: 'custrecord_itbs_ins_specf_covers', value: Number(l.cover) });
      c.setValue({ fieldId: 'custrecord_itbs_ins_specif_cover_details', value: l.siText });
      c.setValue({ fieldId: 'custrecord_itbs_ins_specif_premium', value: l.premText });
      c.save();
      added++;
    });
    Object.keys(byCover).forEach(k => {
      record.submitFields({ type: SLIP_COVER, id: Number(byCover[k].line), values: { isinactive: true } });
      removed++;
    });
    return { added, changed, removed };
  }

  // Spec slip form for each portal type (Motor / Non-Motor), as in portal_specs.
  const SLIP_FORM = { Motor: 290, 'Non-Motor': 291 };

  /**
   * Lists for the cover details on the New / Edit slip form, before the slip
   * exists: policy types of the type's financial class, and the cover types.
   */
  function slipFormOptions(slipType) {
    const fc = CLASS_FOR_FORM[SLIP_FORM[slipType === 'Non-Motor' ? 'Non-Motor' : 'Motor']];
    return { financialClass: String(fc), policyTypes: policyTypes(fc), coverTypes: coverTypes() };
  }

  /** Cover lines sent with the New / Edit slip form, saved on the slip (slip id = internal id). */
  function saveSlipLines(slipId, lines) {
    const slip = record.load({ type: SLIP, id: Number(slipId) });
    return summary(syncSlip(slipId, slipClass(slip), cleanLines(lines)));
  }

  const summary = s => [s.added && s.added + ' added', s.changed && s.changed + ' changed', s.removed && s.removed + ' removed']
    .filter(Boolean).join(', ') || 'no changes';

  /**
   * Save the pop-up.
   * @returns {{message: string}}
   */
  function save(resource, row, lines) {
    const ls = cleanLines(lines);
    if (resource === 'specs') {
      const slip = record.load({ type: SLIP, id: Number(row.nsid) });
      const s = syncSlip(row.nsid, slipClass(slip), ls);
      return { message: 'Cover details on ' + row.id + ' saved: ' + summary(s) + '.' };
    }
    if (resource === 'endorsements') {
      if (!ls.length) throw new Error('Add at least one cover.');
      if (endoCovers(row.nsid).length) throw new Error('Cover details are already set on ' + row.id + '. NetSuite only lets them be set once.');
      const endo = record.load({ type: ENDO, id: Number(row.nsid) });
      const fc = endo.getValue({ fieldId: 'custrecord_itbs_ins_class' });
      ls.forEach(l => {
        const c = record.create({ type: ENDO_COVER });
        c.setValue({ fieldId: 'custrecord_itbs_ins_endor_id', value: Number(row.nsid) });
        if (isId(fc)) c.setValue({ fieldId: 'custrecord_itbs_endo_financial_class', value: Number(fc) });
        if (isId(l.coverType)) c.setValue({ fieldId: 'custrecord_itbs_endo_cover_type', value: Number(l.coverType) });
        if (isId(l.policyType)) c.setValue({ fieldId: 'custrecord_itbs_endo_policy_type', value: Number(l.policyType) });
        c.setValue({ fieldId: 'custrecord_itbs_endo_cover', value: Number(l.cover) });
        if (l.sumInsured !== '') c.setValue({ fieldId: 'custrecord_itbs_endo_sum_insured', value: Number(l.sumInsured) });
        c.setValue({ fieldId: 'custrecord_itbs_endo_premium', value: l.premText });
        c.save();
      });
      const slipId = slipOfEndorsement(endo);
      let msg = 'Cover details on ' + row.id + ' saved (' + ls.length + ' covers).';
      if (slipId) msg += ' Specification slip: ' + summary(syncSlip(slipId, fc, ls)) + '.';
      return { message: msg };
    }
    throw new Error('Cover details are only on specification slips and endorsements.');
  }

  /* ---------------- Endorsement fleet details ---------------- */

  function fleetOptions(row) {
    const endo = record.load({ type: ENDO, id: Number(row.nsid) });
    let ids = endo.getValue({ fieldId: 'custrecord_itbs_ins_fleet_id' }) || [];
    let names = endo.getText({ fieldId: 'custrecord_itbs_ins_fleet_id' }) || [];
    if (!Array.isArray(ids)) { ids = ids ? [ids] : []; names = names ? [names] : []; }
    return { fleets: ids.map((id, i) => ({ id: String(id), name: names[i] || String(id) })) };
  }

  function fleetVehicles(row, fleetId) {
    const allowed = fleetOptions(row).fleets.map(f => f.id);
    if (allowed.indexOf(clean(fleetId)) === -1) throw new Error('That fleet is not on ' + row.id + '.');
    return allRows(search.create({
      type: 'customrecord_itbs_ins_vehicles',
      filters: [['custrecord_itbs_ins_veh_in_fleet', 'anyof', clean(fleetId)], 'AND', ['isinactive', 'is', 'F']],
      columns: ['name', 'custrecord_itbs_ins_veh_sum_insured']
    })).map(r => ({ id: String(r.id), name: r.getValue('name'), sumInsured: noCommas(r.getValue('custrecord_itbs_ins_veh_sum_insured')) }));
  }

  /** One fleet line (saveFleetDetails). The vehicle must be in one of the endorsement's fleets. */
  function saveFleet(row, v) {
    const vehicles = fleetVehicles(row, v.fleet);
    const veh = vehicles.filter(x => x.id === clean(v.vehicle))[0];
    if (!veh) throw new Error('Pick a vehicle from the fleet.');
    const next = noCommas(v.newSumInsured);
    if (next && isNaN(Number(next))) throw new Error('New sum insured must be a number.');
    const l = record.create({ type: ENDO_FLEET });
    const set = (f, val) => { try { l.setValue({ fieldId: f, value: val }); } catch (e) { log.debug('fleet field skipped', f); } };
    l.setValue({ fieldId: 'custrecord_itbs_ins_endorsement_id', value: Number(row.nsid) });
    set('custrecord_itbs_ins_name', Number(v.fleet));
    set('custrecord_itbs_ins_vehicle_fleet', Number(veh.id));
    set('custrecord_itbs_ins_sum_insured_fleet', veh.sumInsured === '' ? '' : Number(veh.sumInsured));
    if (next) {
      set('custrecord_itbs_ins_new_sum_insured_flee', Number(next));
      if (veh.sumInsured !== '') set('custrecord_itbs_ins_difference_sum_insur', Number(next) - Number(veh.sumInsured));
    }
    set('custrecord_itbs_ins_new_reg_number_fleet', clean(v.newReg).slice(0, 300));
    set('custrecord_itbs_ins_new_color_fleet', clean(v.newColor).slice(0, 300));
    set('custrecord_itbs_ins_new_engine_num_fleet', clean(v.newEngine).slice(0, 300));
    // The ITBS save script writes "_fleet", but the field is "_f" (a whole number).
    const cc = noCommas(v.newCc);
    if (cc && !/^\d+$/.test(cc)) throw new Error('New cubic capacity must be a whole number.');
    if (cc) set('custrecord_itbs_ins_new_cubic_capacity_f', Number(cc));
    set('custrecord_itbs_ins_vehicle_sold_fleet', v.sold === true);
    const id = l.save();
    return { message: 'Fleet line for ' + veh.name + ' added to ' + row.id + '.', id };
  }

  return { options, covers, save, fleetOptions, fleetVehicles, saveFleet, slipCovers, endoCovers, slipFormOptions, saveSlipLines };
});
