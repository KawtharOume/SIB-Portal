/**
 * The "Next step" buttons (A1/A6): what each record can do next, and doing
 * it in NetSuite. Every action:
 *   1. checks the user's portal role (portal_perms) - refused otherwise,
 *   2. checks the record is in the right state and passes the same checks
 *      NetSuite's client scripts make (portal_validation),
 *   3. does the NetSuite step - the same one the ITBS button/script does,
 *   4. is written to the portal audit log by the Suitelet,
 *   5. returns the record it created/changed so the portal can open it.
 *
 * Steps that need a decision from SIB before they can be automated (Issue
 * Policy from a vendor bill, Customer Invoice from a policy) are offered as
 * "Open in NetSuite" instead of guessing at the process.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/record', 'N/query', 'N/search', 'N/workflow', 'N/runtime', 'N/log',
  './portal_perms', './portal_validation', './portal_vehicle'],
(record, query, search, workflow, runtime, log, perms, valid, portalVehicle) => {

  const NS_TYPE = {
    leads: 'lead', prospects: 'prospect', customers: 'customer', opportunities: 'opportunity',
    specs: 'customsale_itbs_ins_specif_slip', quotations: 'estimate',
    cra: 'customrecord_itbs_ins_risk_assessment', placing: 'purchaseorder', bills: 'vendorbill',
    policies: 'customsale_itbs_ins_sales_policy', invoices: 'invoice', payments: 'customerpayment',
    endorsements: 'customrecord_itbs_ins_endorsement', claims: 'customrecord_itbs_claim_form_motor'
  };

  // Estimate form -> placing order form, as in _itbs_cs_createPoFunction.js.
  const PO_FORM_FOR_ESTIMATE_FORM = { 321: 310, 319: 308, 320: 309 };
  const SKIP_ITEM = '4851'; // never copied to the placing order (same script)

  // Deployment parameters for approving placing orders through the SIB
  // approval workflow (A1 - never by writing approvalstatus directly).
  const P_WORKFLOW = 'custscript_itbs_portal_po_workflow';
  const P_WF_APPROVE = 'custscript_itbs_portal_po_wf_approve';
  const P_WF_REJECT = 'custscript_itbs_portal_po_wf_reject';

  const clean = v => String(v === undefined || v === null ? '' : v).trim();
  const isId = v => /^\d+$/.test(clean(v));
  const tranId = id => {
    const r = query.runSuiteQL({ query: 'SELECT tranid FROM transaction WHERE id = ?', params: [Number(id)] }).asMappedResults();
    return r.length ? r[0].tranid : String(id);
  };
  const param = id => { try { return clean(runtime.getCurrentScript().getParameter({ name: id })); } catch (e) { return ''; } };

  /* ------------------------------------------------------------------ */
  /* What can be done next - drives the NEXT STEP bar and the buttons.   */
  /* ------------------------------------------------------------------ */

  /**
   * @param {string} resource
   * @param {Object} row portal_data row (status text etc.)
   * @param {Object} p portal_perms
   * @returns {{next: Object|null, actions: Array}} next = the primary step
   */
  function available(resource, row, p) {
    const can = (right, type) => perms.can(p, right, type);
    const st = clean(row.status).toLowerCase();
    const acts = [];
    const add = (key, label, desc, extra) => acts.push(Object.assign({ key, label, desc }, extra || {}));
    const who = row.name || row.insurer || 'this client';

    switch (resource) {
      case 'leads':
        if (can('create', 'opportunities')) add('convert', 'Convert to Opportunity', 'Create an opportunity for ' + who + ' in NetSuite. The lead becomes a prospect.', { form: 'convert' });
        break;
      case 'opportunities':
        if (can('create', 'specs')) add('createSpecSlip', 'Create Specification', 'Raise a specification slip from this opportunity so insurers can be approached.', { form: 'spec' });
        break;
      case 'specs':
        if (/lost/.test(st)) break;
        if (!/won/.test(st)) {
          if (can('setSlipWon')) {
            add('setWon', 'Set Status Won', 'Mark this slip Won with its insurer before a quotation can be raised.');
            add('setLost', 'Set Lost', 'Close this slip as lost, with the reason. It leaves the "waiting on insurer" list.', { form: 'lost' });
          }
        }
        else if (can('create', 'quotations')) add('createQuotation', 'Create Quotation', 'This slip is won, so a quotation can be issued to ' + who + '.');
        break;
      case 'quotations':
        if (!clean(row.placing) || row.placing === '-') {
          if (can('create', 'placing')) add('createPlacingOrder', 'Create Placing Order', 'Place the risk with the insurer on the specification slip. The order routes for approval.');
        }
        break;
      case 'placing':
        if (/pending supervisor approval|pending approval/.test(st)) {
          if (can('approvePO')) {
            add('approve', 'Approve', 'Approve this placing order through the SIB approval workflow.');
            add('reject', 'Reject', 'Reject this placing order. You will be asked for a reason.', { form: 'reason' });
          }
        } else if (/pending bill|partially/.test(st) && can('create', 'bills')) {
          add('createVendorBill', 'Create Vendor Bill', 'Approved - record what is owed to ' + (row.insurer || 'the insurer') + '.');
        }
        break;
      case 'bills':
        if (can('issuePolicy')) add('openNs', 'Issue Policy', 'Issue the policy in NetSuite. (The portal step is waiting on SIB to confirm how a policy is raised from a bill.)', { ns: true });
        break;
      case 'policies':
        if (can('create', 'invoices')) add('openNs', 'Create Customer Invoice', 'Raise the invoice in NetSuite. (The portal step is waiting on SIB to confirm how an invoice is raised from a policy.)', { ns: true });
        break;
      case 'invoices':
        if (Number(row.balance) > 0 && can('acceptPayment')) add('acceptPayment', 'Accept Payment', 'Record a payment against the ' + row.balance + ' outstanding.', { form: 'payment' });
        break;
      case 'cra':
        if (/pending/.test(st) && can('approveCra') && p.userId && Number(row.nextApproverId) === p.userId) {
          add('approveCra', 'Approve Assessment', 'Approve the risk assessment. Every risk line must be scored.');
          add('rejectCra', 'Reject Assessment', 'Reject - NetSuite blacklists and deactivates the client.', { form: 'reason' });
        }
        break;
      default:
    }
    return { next: acts[0] || null, actions: acts };
  }

  /* ------------------------------------------------------------------ */
  /* The steps                                                           */
  /* ------------------------------------------------------------------ */

  /** Lead -> Opportunity. The lead moves to Prospect when NetSuite saves it. */
  function convertLead(row, input) {
    const opp = record.create({ type: record.Type.OPPORTUNITY, isDynamic: true });
    opp.setValue({ fieldId: 'entity', value: Number(row.nsid) });
    if (clean(input.title)) opp.setValue({ fieldId: 'title', value: clean(input.title).slice(0, 99) });
    if (input.line === 'Motor' || input.line === 'Non-Motor') opp.setText({ fieldId: 'custbody_itbs_ins_type_motor_non_motor', text: input.line });
    if (isId(input.policyClass)) opp.setValue({ fieldId: 'custbody_itbs_ins_policy_class', value: Number(input.policyClass) });
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean(input.expClose))) {
      const d = clean(input.expClose).split('-').map(Number);
      opp.setValue({ fieldId: 'expectedclosedate', value: new Date(d[0], d[1] - 1, d[2]) });
    }
    const id = opp.save({ enableSourcing: true, ignoreMandatoryFields: false });
    const no = tranId(id);
    return { message: 'Opportunity ' + no + ' created for ' + row.name + '.', nextType: 'opportunities', nextId: no, nsType: 'opportunity', nsId: id };
  }

  /** Opportunity -> Specification Slip (header and item lines copied across). */
  function createSpecSlip(row, input) {
    const opp = record.load({ type: 'opportunity', id: Number(row.nsid) });
    const slip = record.create({ type: NS_TYPE.specs, isDynamic: true });
    slip.setValue({ fieldId: 'entity', value: opp.getValue('entity') });
    ['subsidiary', 'department', 'class', 'location', 'custbody_itbs_ins_type_motor_non_motor', 'custbody_itbs_ins_policy_class']
      .forEach(f => { const v = opp.getValue(f); if (v !== '' && v !== null) { try { slip.setValue({ fieldId: f, value: v }); } catch (e) { log.debug('spec slip field skipped', f); } } });
    slip.setValue({ fieldId: 'custbody_itbs_ins_pls_opportunity', value: Number(row.nsid) });
    if (isId(input.insurer)) slip.setValue({ fieldId: 'custbody_itbs_ins_pls_insurer', value: Number(input.insurer) });
    if (clean(input.sumInsured) && !isNaN(Number(input.sumInsured))) slip.setValue({ fieldId: 'custbody_itbs_ins_pls_sum_insured', value: Number(input.sumInsured) });
    if (clean(input.premium) && !isNaN(Number(input.premium))) slip.setValue({ fieldId: 'custbody_itbs_ins_pls_premium', value: Number(input.premium) });
    // Motor: the first vehicle insured on the opportunity.
    try {
      const veh = portalVehicle.listForOpportunity(row.id) || [];
      if (veh.length && veh[0].id) slip.setValue({ fieldId: 'custbody_itbs_ins_opportunity_vehicle', value: Number(veh[0].id) });
    } catch (e) { log.debug('no vehicle for spec slip', e.message); }
    const n = opp.getLineCount({ sublistId: 'item' });
    for (let i = 0; i < n; i++) {
      slip.selectNewLine({ sublistId: 'item' });
      slip.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: opp.getSublistValue({ sublistId: 'item', fieldId: 'item', line: i }) });
      ['quantity', 'rate', 'amount', 'description'].forEach(f => {
        const v = opp.getSublistValue({ sublistId: 'item', fieldId: f, line: i });
        if (v !== '' && v !== null) slip.setCurrentSublistValue({ sublistId: 'item', fieldId: f, value: v });
      });
      slip.commitLine({ sublistId: 'item' });
    }
    const id = slip.save({ enableSourcing: true, ignoreMandatoryFields: false });
    const no = tranId(id);
    return { message: 'Specification slip ' + no + ' created from ' + row.id + '. Complete the cover details and insurer, then set it Won.', nextType: 'specs', nextId: no, nsType: NS_TYPE.specs, nsId: id };
  }

  /** Specification Slip -> status Won (B). Needs an insurer. */
  function setWon(row) {
    const slip = record.load({ type: NS_TYPE.specs, id: Number(row.nsid), isDynamic: true });
    valid.requireInsurer(slip.getValue('custbody_itbs_ins_pls_insurer'), row.id);
    slip.setValue({ fieldId: 'transtatus', value: 'B' });
    slip.save({ enableSourcing: true, ignoreMandatoryFields: false });
    return { message: row.id + ' marked Won - a quotation can now be raised.', nextType: 'specs', nextId: row.id, nsType: NS_TYPE.specs, nsId: row.nsid };
  }

  /**
   * Specification Slip -> Lost, with the reason. NetSuite's slip type needs a
   * "Lost" status (id SPEC_LOST_STATUS, C) - the reason is also written to
   * the top of the memo so it shows on the slip and in searches.
   */
  const SPEC_LOST_STATUS = 'C';
  function setLost(row, input) {
    const reason = clean(input.reason);
    if (!reason) throw new Error('Choose why the slip was lost.');
    const slip = record.load({ type: NS_TYPE.specs, id: Number(row.nsid), isDynamic: true });
    try { slip.setValue({ fieldId: 'transtatus', value: SPEC_LOST_STATUS }); }
    catch (e) {
      throw new Error('NetSuite\'s Specification Slip has no "Lost" status yet. An administrator needs to add it ' +
        '(Customization > Transaction Types > Specification Slip > Statuses, ID ' + SPEC_LOST_STATUS + ').');
    }
    const note = 'Lost: ' + reason + (clean(input.details) ? ' - ' + clean(input.details) : '');
    const memo = clean(slip.getValue('memo'));
    slip.setValue({ fieldId: 'memo', value: (note + (memo ? ' | ' + memo : '')).slice(0, 999) });
    slip.save({ enableSourcing: true, ignoreMandatoryFields: true });
    return { message: row.id + ' marked Lost (' + reason + ').', nextType: 'specs', nextId: row.id, nsType: NS_TYPE.specs, nsId: row.nsid };
  }

  /** Won Specification Slip -> Quotation (estimate). */
  function createQuotation(row) {
    const existing = query.runSuiteQL({
      query: "SELECT tranid FROM transaction WHERE type = 'Estimate' AND voided = 'F' AND custbody_itbs_ins_specification_slip = ?",
      params: [Number(row.nsid)]
    }).asMappedResults();
    if (existing.length) throw new Error('Quotation ' + existing[0].tranid + ' already exists for ' + row.id + '.');
    const slip = record.load({ type: NS_TYPE.specs, id: Number(row.nsid) });
    if (!/won/i.test(slip.getText('transtatus') || row.status || '')) throw new Error(row.id + ' must be Won before a quotation is raised.');
    const est = record.create({ type: record.Type.ESTIMATE, isDynamic: true });
    est.setValue({ fieldId: 'entity', value: slip.getValue('entity') });
    ['subsidiary', 'department', 'class', 'location', 'custbody_itbs_ins_type_motor_non_motor', 'custbody_itbs_ins_policy_class']
      .forEach(f => { const v = slip.getValue(f); if (v !== '' && v !== null) { try { est.setValue({ fieldId: f, value: v }); } catch (e) { log.debug('estimate field skipped', f); } } });
    est.setValue({ fieldId: 'custbody_itbs_ins_specification_slip', value: Number(row.nsid) });
    const oppId = slip.getValue('custbody_itbs_ins_pls_opportunity');
    if (oppId) {
      est.setValue({ fieldId: 'custbody_itbs_ins_pls_opportunity', value: oppId });
      try { est.setValue({ fieldId: 'opportunity', value: oppId }); } catch (e) { log.debug('estimate opportunity link skipped', e.message); }
    }
    const n = slip.getLineCount({ sublistId: 'item' });
    for (let i = 0; i < n; i++) {
      est.selectNewLine({ sublistId: 'item' });
      est.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: slip.getSublistValue({ sublistId: 'item', fieldId: 'item', line: i }) });
      ['quantity', 'rate', 'amount', 'description', 'custcol_itbs_related_item'].forEach(f => {
        let v; try { v = slip.getSublistValue({ sublistId: 'item', fieldId: f, line: i }); } catch (e) { v = ''; }
        if (v !== '' && v !== null && v !== undefined) { try { est.setCurrentSublistValue({ sublistId: 'item', fieldId: f, value: v }); } catch (e) { log.debug('estimate line field skipped', f); } }
      });
      est.commitLine({ sublistId: 'item' });
    }
    const id = est.save({ enableSourcing: true, ignoreMandatoryFields: false });
    const no = tranId(id);
    return { message: 'Quotation ' + no + ' created from ' + row.id + '.', nextType: 'quotations', nextId: no, nsType: 'estimate', nsId: id };
  }

  /**
   * Quotation -> Placing Order (purchase order to the insurer). Same steps as
   * the ITBS "Create Placing Order" button (_itbs_cs_createPoFunction.js):
   * form mapping, insurer/plan/vehicle/insurance type from the slip, lines
   * from each estimate line's related item (item 4851 skipped), then the PO
   * is written back on the estimate.
   */
  /**
   * The quotation, its slip and client, checked before a placing order is made from it
   * (once per quotation, insurer on the slip, client's CRA done).
   */
  function placingSource(row) {
    const est = record.load({ type: record.Type.ESTIMATE, id: Number(row.nsid) });
    const already = est.getValue('custbody_itbs_placing_orde_ref');
    if (already) throw new Error('Placing order ' + tranId(already) + ' already exists for ' + row.id + '.');
    const slipId = est.getValue('custbody_itbs_ins_specification_slip');
    if (!slipId) throw new Error(row.id + ' has no specification slip - the insurer comes from the slip.');
    const slip = search.lookupFields({ type: NS_TYPE.specs, id: slipId,
      columns: ['tranid', 'custbody_itbs_ins_pls_insurer', 'custbody_itbs_insurance_type',
        'custbody_itbs_ins_opportunity_vehicle', 'custbody_itbs_ins_pls_insurance_plan_c'] });
    const first = v => (Array.isArray(v) ? (v[0] && v[0].value) : v) || '';
    const firstText = v => (Array.isArray(v) ? (v[0] && v[0].text) : '') || '';
    const insurer = first(slip.custbody_itbs_ins_pls_insurer);
    valid.requireInsurer(insurer, slip.tranid);

    // The placing order's Customer Insured only takes a client whose risk assessment is done
    // (CRA Completed ticked) - every placing order in NetSuite has one. Say so before NetSuite refuses.
    const client = search.lookupFields({ type: search.Type.CUSTOMER, id: est.getValue('entity'), columns: ['entityid', 'altname', 'custentityitbs_ins_cra_completed'] });
    if (!client.custentityitbs_ins_cra_completed) {
      throw new Error((client.altname || client.entityid || 'The client') + ' has no completed risk assessment (CRA). Complete and approve the CRA for this client first, then create the placing order.');
    }

    const lines = [];
    const n = est.getLineCount({ sublistId: 'item' });
    for (let i = 0; i < n; i++) {
      const item = String(est.getSublistValue({ sublistId: 'item', fieldId: 'item', line: i }) || '');
      if (item === SKIP_ITEM) continue;
      const related = est.getSublistValue({ sublistId: 'item', fieldId: 'custcol_itbs_related_item', line: i });
      if (!related) continue;
      lines.push({ item: String(related), itemName: est.getSublistText({ sublistId: 'item', fieldId: 'custcol_itbs_related_item', line: i }) || '',
        description: est.getSublistValue({ sublistId: 'item', fieldId: 'description', line: i }) || '',
        quantity: Math.abs(Number(est.getSublistValue({ sublistId: 'item', fieldId: 'quantity', line: i })) || 1),
        rate: est.getSublistValue({ sublistId: 'item', fieldId: 'amount', line: i }) });
    }
    return {
      est, slip, client, lines,
      form: PO_FORM_FOR_ESTIMATE_FORM[Number(est.getValue('customform'))] || null,
      values: {
        insurer: String(insurer),
        date: '',
        type: clean(est.getValue('custbody_itbs_ins_type_motor_non_motor')),
        insuranceType: clean(first(slip.custbody_itbs_insurance_type)),
        plan: clean(first(slip.custbody_itbs_ins_pls_insurance_plan_c)),
        vehicle: clean(first(slip.custbody_itbs_ins_opportunity_vehicle)),
        cls: clean(est.getValue('class')),
        dept: clean(est.getValue('department')),
        location: clean(est.getValue('location')),
        memo: ''
      },
      names: {
        insurer: firstText(slip.custbody_itbs_ins_pls_insurer),
        insuranceType: firstText(slip.custbody_itbs_insurance_type),
        plan: firstText(slip.custbody_itbs_ins_pls_insurance_plan_c),
        vehicle: firstText(slip.custbody_itbs_ins_opportunity_vehicle),
        customer: est.getText('entity') || client.altname || client.entityid || '',
        quote: row.id, spec: slip.tranid || '',
        subsidiary: est.getText('subsidiary') || '',
        typeText: est.getText('custbody_itbs_ins_type_motor_non_motor') || ''
      }
    };
  }

  /** NetSuite's own options for a field: [{id, name}]. */
  function optionsOf(rec, fieldId, sublistId) {
    try {
      const f = sublistId ? rec.getCurrentSublistField({ sublistId: sublistId, fieldId: fieldId }) : rec.getField({ fieldId: fieldId });
      return f.getSelectOptions().filter(o => o.value !== '' && o.value !== null).map(o => ({ id: String(o.value), name: o.text }));
    } catch (e) {
      log.debug({ title: 'placing order list not read: ' + fieldId, details: e.message });
      return [];
    }
  }

  /**
   * New placing order form: what the quotation and slip fill in, its item lines,
   * and the placing order's own lists (insurers, types, plans, AP items, tax codes).
   * Nothing is created in NetSuite here.
   */
  function placingForm(row, p) {
    const avail = available('quotations', row, p).actions.map(a => a.key);
    if (avail.indexOf('createPlacingOrder') === -1) throw new Error('A placing order can\'t be created from ' + row.id + ' with your role or in its current status.');
    const src = placingSource(row);
    const sql = (q, params) => query.runSuiteQL({ query: q, params: params || [] }).asMappedResults();

    // A scratch placing order on the right form, never saved: NetSuite's lists and each line's default tax code.
    const po = record.create({ type: record.Type.PURCHASE_ORDER, isDynamic: true });
    if (src.form) po.setValue({ fieldId: 'customform', value: src.form });
    try { po.setValue({ fieldId: 'entity', value: Number(src.values.insurer) }); } catch (e) { log.debug('placing form: insurer not set', e.message); }
    const lists = {
      type: optionsOf(po, 'custbody_itbs_ins_type_motor_non_motor'),
      insuranceType: optionsOf(po, 'custbody_itbs_insurance_type'),
      plan: optionsOf(po, 'custbody_itbs_ins_pls_insurance_plan_c')
    };
    const lines = src.lines.map(l => {
      let tax = '';
      try {
        po.selectNewLine({ sublistId: 'item' });
        po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: Number(l.item) });
        tax = clean(po.getCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode' }));
        if (!lists.taxCode) lists.taxCode = optionsOf(po, 'taxcode', 'item');
        po.cancelLine({ sublistId: 'item' });
      } catch (e) { log.debug('placing form: line default not read', e.message); }
      return { itemId: l.item, item: l.itemName, description: l.description, qty: String(l.quantity), rate: l.rate, tax: tax };
    });
    lists.taxCode = lists.taxCode || [];
    // Tax rates, for the totals on the form.
    if (lists.taxCode.length) {
      try {
        const rates = {};
        sql('SELECT id, rate FROM salestaxitem WHERE id IN (' + lists.taxCode.map(t => Number(t.id)).filter(Boolean).join(', ') + ')')
          .forEach(r => { rates[String(r.id)] = r.rate; });
        lists.taxCode.forEach(t => { const r = parseFloat(String(rates[t.id] || '').replace('%', '')); t.rate = isNaN(r) ? 0 : (r > 1 ? r / 100 : r); });
      } catch (e) { log.debug('placing form: tax rates not read', e.message); }
    }
    // Insurers: the vendors Safelane places with (every insurer on its placing orders), plus the slip's.
    try {
      lists.insurer = sql("SELECT t.entity AS id, BUILTIN.DF(t.entity) AS name FROM transaction t WHERE t.type = 'PurchOrd' AND t.tranid LIKE 'PO/SIB/%'" +
        ' GROUP BY t.entity, BUILTIN.DF(t.entity) ORDER BY 2').map(r => ({ id: String(r.id), name: r.name }));
    } catch (e) { lists.insurer = []; log.debug('placing form: insurers not read', e.message); }
    if (src.values.insurer && !lists.insurer.some(o => o.id === src.values.insurer)) lists.insurer.unshift({ id: src.values.insurer, name: src.names.insurer || src.values.insurer });
    // Items, as NetSuite's placing order Item list has them for Safelane: every active item it can buy -
    // the " - AP" items, other purchase items, expense and discount items, including those a parent
    // company shares with its subsidiaries. Sale-only items (" - AR", Brokerage Fee...) and payment items are left out.
    try {
      lists.items = sql("SELECT i.id, i.itemid AS code, i.displayname AS name, i.itemtype AS type, i.description FROM item i WHERE i.isinactive = 'F'" +
        " AND (EXISTS (SELECT 1 FROM itemsubsidiarymap m WHERE m.item = i.id AND m.subsidiary = 11) OR i.includechildren = 'T')" +
        " AND NVL(i.subtype, '-') <> 'Sale' AND i.itemtype NOT IN ('Payment', 'Subtotal', 'Description', 'Markup', 'Group', 'Kit')" +
        " ORDER BY UPPER(i.itemid)")
        .map(r => ({ id: String(r.id), code: r.code, name: r.name || r.code, type: r.type, description: r.description || '', price: '', taxCode: '' }));
    } catch (e) { lists.items = []; log.debug('placing form: items not read', e.message); }
    lines.forEach(l => { if (!lists.items.some(i => i.id === String(l.itemId))) lists.items.push({ id: String(l.itemId), code: l.item, name: l.item, description: '', price: '', taxCode: '' }); });
    const today = new Date();
    src.values.date = today.getFullYear() + '-' + ('0' + (today.getMonth() + 1)).slice(-2) + '-' + ('0' + today.getDate()).slice(-2);
    return { values: src.values, names: src.names, lines, lists };
  }

  /**
   * Quotation -> Placing order, as the ITBS button does. With input.values / input.lines
   * (the portal's New placing order form), those are used in place of the quotation's.
   */
  function createPlacingOrder(row, input) {
    const src = placingSource(row);
    const v = Object.assign({}, src.values, (input && input.values) || {});
    const given = input && Array.isArray(input.lines);
    const lines = given
      ? input.lines.filter(l => isId(l.itemId)).map(l => ({ item: clean(l.itemId), quantity: Math.abs(Number(l.qty)) || 1,
          rate: clean(l.rate) === '' ? '' : Number(String(l.rate).replace(/[^0-9.\-]/g, '')), description: clean(l.description), tax: isId(l.taxCode) ? clean(l.taxCode) : '' }))
      : src.lines;
    if (!lines.length) throw new Error(row.id + ' has no lines with a related placing item, so there is nothing to place.');
    if (!lines.some(l => Number(l.rate))) throw new Error(row.id + ' has no amounts on its lines (total 0.00). ' + (given ? 'Enter the rates on the items.' : 'Edit the quotation and enter the premium and fees first.'));
    if (!isId(v.insurer)) throw new Error('Pick the insurer.');

    const est = src.est;
    const po = record.create({ type: record.Type.PURCHASE_ORDER, isDynamic: true });
    if (src.form) po.setValue({ fieldId: 'customform', value: src.form });
    const set = (f, x) => { if (x !== '' && x !== null && x !== undefined) po.setValue({ fieldId: f, value: x }); };
    const setId = (f, x) => { if (isId(x)) po.setValue({ fieldId: f, value: Number(x) }); };
    setId('entity', v.insurer);
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(v.date));
    if (d) po.setValue({ fieldId: 'trandate', value: new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3])) });
    setId('custbody_itbs_ins_type_motor_non_motor', v.type);
    set('subsidiary', est.getValue('subsidiary'));
    setId('location', v.location);
    setId('class', v.cls);
    setId('department', v.dept);
    set('custbody_itbs_sib_reference_quote', Number(row.nsid));
    setId('custbody_itbs_insurance_type', v.insuranceType);
    set('custbody_itbs_ins_customer_insured', est.getValue('entity'));
    setId('custbody_itbs_vehicle_po', src.values.vehicle);   // the slip's vehicle; not changed on the form
    setId('custbody_itbs_ins_pls_insurance_plan_c', v.plan);
    if (clean(v.memo)) po.setValue({ fieldId: 'memo', value: clean(v.memo).slice(0, 999) });
    lines.forEach(l => {
      po.selectNewLine({ sublistId: 'item' });
      po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: Number(l.item) });
      po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: l.quantity });
      po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: l.rate });
      if (l.description) po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'description', value: l.description });
      if (l.tax) po.setCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode', value: Number(l.tax) });
      po.commitLine({ sublistId: 'item' });
    });
    const poId = po.save({ enableSourcing: true, ignoreMandatoryFields: false });
    record.submitFields({ type: record.Type.ESTIMATE, id: Number(row.nsid), values: { custbody_itbs_placing_orde_ref: poId } });
    const no = tranId(poId);
    return { message: 'Placing order ' + no + ' created and sent for approval.', nextType: 'placing', nextId: no, nsType: 'purchaseorder', nsId: poId };
  }

  /** Approve / reject through the SIB approval workflow - never by setting approvalstatus. */
  function decidePlacing(row, approve, input, user) {
    const wf = param(P_WORKFLOW), actionId = param(approve ? P_WF_APPROVE : P_WF_REJECT);
    if (!wf || !actionId) {
      throw new Error('Approving from the portal is not switched on yet: an administrator needs to set the approval workflow and its ' +
        (approve ? 'Approve' : 'Reject') + ' action on the SIB Portal data Suitelet deployment (parameters ' + P_WORKFLOW + ', ' +
        (approve ? P_WF_APPROVE : P_WF_REJECT) + '). Until then approve it in NetSuite.');
    }
    if (!approve && !clean(input.reason)) throw new Error('Give a reason for rejecting ' + row.id + '.');
    workflow.trigger({ recordType: 'purchaseorder', recordId: Number(row.nsid), workflowId: wf, actionId: actionId });
    if (!approve) addNote('purchaseorder', row.nsid, 'Rejected in the SIB portal by ' + (user && user.name), clean(input.reason));
    return { message: row.id + (approve ? ' approved.' : ' rejected.'), nextType: 'placing', nextId: row.id, nsType: 'purchaseorder', nsId: row.nsid };
  }

  /** NetSuite's own Bill transform of a placing order; nothing is saved here. */
  function billFrom(row) {
    return record.transform({ fromType: record.Type.PURCHASE_ORDER, fromId: Number(row.nsid), toType: record.Type.VENDOR_BILL, isDynamic: true });
  }
  const POLICY_NO = 'custbody_itbs_sib_reference_debit_no';

  // The transform does not carry the insured customer over, so it is read from the placing order.
  function insuredCustomer(row) {
    return query.runSuiteQL({ query: `SELECT c.id, c.entityid || ' ' || c.altname AS name FROM transaction t
      JOIN customer c ON c.id = t.custbody_itbs_ins_customer_insured WHERE t.id = ?`, params: [Number(row.nsid)] })
      .asMappedResults()[0] || null;
  }

  /** What the New Vendor Bill screen shows before anything is saved. */
  function billDraft(row, p) {
    if (!available('placing', row, p).actions.some(a => a.key === 'createVendorBill')) {
      throw new Error('A vendor bill can only be created from an approved placing order that is not billed yet, by a role that may create bills.');
    }
    const bill = billFrom(row);
    const sublistId = 'item';
    const text = fieldId => bill.getText({ fieldId }) || '';
    const lines = [];
    for (let line = 0; line < bill.getLineCount({ sublistId }); line++) {
      const value = fieldId => bill.getSublistValue({ sublistId, fieldId, line });
      const label = fieldId => bill.getSublistText({ sublistId, fieldId, line }) || '';
      lines.push({ item: label('item'), description: value('description') || '', quantity: Number(value('quantity')) || 0,
        rate: Number(value('rate')) || 0, taxCode: label('taxcode') });
    }
    const customer = insuredCustomer(row);
    return { placing: row.id, vendor: text('entity'), customer: customer ? customer.name : '',
      subsidiary: text('subsidiary'), currency: text('currency'), memo: bill.getValue({ fieldId: 'memo' }) || '', lines };
  }

  /** Approved Placing Order -> Vendor Bill, with what was entered on the screen. */
  function createVendorBill(row, input) {
    const debitNote = clean(input.debitNote), policyNo = clean(input.policyNo);
    if (!debitNote) throw new Error('Enter the debit note number.');
    if (!policyNo) throw new Error('Enter the policy number.');
    const day = (v, what) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(v));
      if (!m) throw new Error('Enter the ' + what + '.');
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    };
    const date = day(input.date, 'bill date');
    const due = clean(input.dueDate) ? day(input.dueDate, 'due date') : null;
    const bill = billFrom(row);
    const customer = insuredCustomer(row);
    if (customer) bill.setValue({ fieldId: 'custbody_itbs_ins_customer_insured', value: customer.id });
    const sublistId = 'item';
    const count = bill.getLineCount({ sublistId });
    const rates = Array.isArray(input.rates) ? input.rates : [];
    if (rates.length !== count) throw new Error('The placing order lines have changed. Open the bill screen again.');
    const numbers = rates.map(r => {
      const n = Number(clean(r));
      if (!clean(r) || !isFinite(n) || n < 0) throw new Error('Each line needs a rate of 0 or more.');
      return n;
    });
    bill.setValue({ fieldId: 'tranid', value: debitNote.slice(0, 45) });
    bill.setValue({ fieldId: POLICY_NO, value: policyNo });
    bill.setValue({ fieldId: 'trandate', value: date });
    if (due) bill.setValue({ fieldId: 'duedate', value: due });
    bill.setValue({ fieldId: 'memo', value: clean(input.memo) });
    numbers.forEach((rate, line) => {
      if (rate === Number(bill.getSublistValue({ sublistId, fieldId: 'rate', line }))) return;
      bill.selectLine({ sublistId, line });
      bill.setCurrentSublistValue({ sublistId, fieldId: 'rate', value: rate });
      const qty = Number(bill.getSublistValue({ sublistId, fieldId: 'quantity', line })) || 1;
      bill.setCurrentSublistValue({ sublistId, fieldId: 'amount', value: Math.round(rate * qty * 100) / 100 });
      bill.commitLine({ sublistId });
    });
    const id = bill.save({ enableSourcing: true, ignoreMandatoryFields: false });
    const no = tranId(id);
    return { message: 'Vendor bill ' + no + ' created from ' + row.id + '.', nextType: 'bills', nextId: no, nsType: 'vendorbill', nsId: id };
  }

  /** Invoice -> Customer Payment (NetSuite's Accept Payment transform). */
  function acceptPayment(row, input) {
    const pay = record.transform({ fromType: record.Type.INVOICE, fromId: Number(row.nsid), toType: record.Type.CUSTOMER_PAYMENT, isDynamic: true });
    if (isId(input.paymentMethod)) pay.setValue({ fieldId: 'paymentmethod', value: Number(input.paymentMethod) });
    if (clean(input.reference)) pay.setValue({ fieldId: 'memo', value: clean(input.reference).slice(0, 200) });
    const amount = Number(input.amount);
    if (amount > 0) {
      const n = pay.getLineCount({ sublistId: 'apply' });
      for (let i = 0; i < n; i++) {
        pay.selectLine({ sublistId: 'apply', line: i });
        if (String(pay.getCurrentSublistValue({ sublistId: 'apply', fieldId: 'internalid' })) === String(row.nsid)) {
          if (amount > Number(row.balance) + 0.005) throw new Error('The payment is more than the ' + row.balance + ' outstanding.');
          pay.setCurrentSublistValue({ sublistId: 'apply', fieldId: 'apply', value: true });
          pay.setCurrentSublistValue({ sublistId: 'apply', fieldId: 'amount', value: amount });
          pay.commitLine({ sublistId: 'apply' });
        }
      }
    }
    const id = pay.save({ enableSourcing: true, ignoreMandatoryFields: false });
    const no = tranId(id);
    return { message: 'Payment ' + no + ' applied to ' + row.id + '.', nextType: 'payments', nextId: no, nsType: 'customerpayment', nsId: id };
  }

  /** Risk assessment approve / reject - NetSuite's own script then updates the client. */
  function decideCra(row, approve, input) {
    const rec = record.load({ type: NS_TYPE.cra, id: Number(row.nsid), isDynamic: false });
    if (approve) {
      const missing = valid.unscoredRiskLines(rec);
      if (missing.length) throw new Error('Score every risk before approving. Not scored: ' + missing.slice(0, 5).join('; ') + (missing.length > 5 ? '…' : ''));
      rec.setValue({ fieldId: 'custrecord_itbs_ins_approval_status_risk', value: 2 });   // Approved
    } else {
      if (!clean(input.reason)) throw new Error('Give a reason for rejecting ' + row.id + '.');
      rec.setValue({ fieldId: 'custrecord_itbs_ins_approval_status_risk', value: 3 });   // Rejected
      rec.setValue({ fieldId: 'custrecord_itbs_ins_reject_reason', value: clean(input.reason).slice(0, 300) });
    }
    rec.save({ ignoreMandatoryFields: false });
    // An approved assessment means the client's CRA is done.
    let ticked = false;
    if (approve) {
      const cust = rec.getValue({ fieldId: 'custrecord_itbs_ins_risk_assmt_customer' });
      try {
        if (cust) { record.submitFields({ type: record.Type.CUSTOMER, id: Number(cust), values: { custentityitbs_ins_cra_completed: true }, options: { ignoreMandatoryFields: true } }); ticked = true; }
      } catch (e) { log.error({ title: 'portal_actions.decideCra: CRA Completed not ticked', details: e }); }
    }
    return { message: row.id + (approve ? ' approved.' + (ticked ? ' CRA Completed is ticked on the client.' : '') : ' rejected - NetSuite has blacklisted the client.'),
      nextType: 'cra', nextId: row.id, nsType: NS_TYPE.cra, nsId: row.nsid };
  }

  function addNote(nsType, nsId, title, text) {
    try {
      const note = record.create({ type: record.Type.NOTE });
      note.setValue({ fieldId: 'title', value: String(title || 'Note').slice(0, 199) });
      note.setValue({ fieldId: 'note', value: String(text || '').slice(0, 3900) });
      const isTran = ['lead', 'prospect', 'customer'].indexOf(nsType) === -1 && nsType.indexOf('customrecord') !== 0;
      if (isTran) note.setValue({ fieldId: 'transaction', value: Number(nsId) });
      else if (nsType.indexOf('customrecord') === 0) { note.setValue({ fieldId: 'recordtype', value: nsType }); note.setValue({ fieldId: 'record', value: Number(nsId) }); }
      else note.setValue({ fieldId: 'entity', value: Number(nsId) });
      return note.save();
    } catch (err) {
      log.error({ title: 'portal_actions.addNote failed', details: err });
      return null;
    }
  }

  /**
   * Run one step. The right is checked again here, whatever the browser sent.
   * @returns {{message, nextType, nextId, nsType, nsId}}
   */
  function run(resource, row, action, input, p, user) {
    const avail = available(resource, row, p).actions.map(a => a.key);
    if (avail.indexOf(action) === -1) {
      throw new Error('"' + action + '" is not available on ' + row.id + ' for your role (' + (p.roleName || 'none') + ') in its current status (' + row.status + ').');
    }
    const i = input || {};
    switch (action) {
      case 'convert': return convertLead(row, i);
      case 'createSpecSlip': return createSpecSlip(row, i);
      case 'setWon': return setWon(row);
      case 'setLost': return setLost(row, i);
      case 'createQuotation': return createQuotation(row);
      case 'createPlacingOrder': return createPlacingOrder(row, i);
      case 'approve': return decidePlacing(row, true, i, user);
      case 'reject': return decidePlacing(row, false, i, user);
      case 'createVendorBill': return createVendorBill(row, i);
      case 'acceptPayment': return acceptPayment(row, i);
      case 'approveCra': return decideCra(row, true, i);
      case 'rejectCra': return decideCra(row, false, i);
      default: throw new Error('That step is done in NetSuite - use Open in NetSuite.');
    }
  }

  return { available, run, billDraft, addNote, placingForm, NS_TYPE };
});
