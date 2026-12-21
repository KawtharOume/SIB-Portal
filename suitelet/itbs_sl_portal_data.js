/**
 * SIB Operations Portal - live data Suitelet.
 * Backs portal.html's CONFIG.dataUrl - every list, record, action, file,
 * print, email and history request from the browser comes through here
 * (post()/postFull() in portal.html), once the index Suitelet's bootstrap
 * has supplied this Suitelet's URL as bootstrap.dataUrl.
 *
 * Rules for every op:
 *  - identity comes from the sibauth cookie / NetSuite session, never the browser;
 *  - the user's SIB Portal Role is read on every request (portal_perms) and
 *    checked before anything is read or changed;
 *  - records are looked up by the number the portal shows, within the
 *    user's scope (own / team / all), never by an internal id from the browser;
 *  - every change is written to the portal audit log, success or failure.
 *
 * Deployment parameters (optional - see docs/portal-changes-A1-A10.md):
 *  custscript_itbs_portal_po_workflow   SIB placing-order approval workflow (internal id or script id)
 *  custscript_itbs_portal_po_wf_approve its Approve button action id
 *  custscript_itbs_portal_po_wf_reject  its Reject button action id
 *
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
define(['N/log', '../lib/portal_identity', '../lib/portal_data', '../lib/portal_files',
  '../lib/portal_leads', '../lib/portal_vehicle', '../lib/portal_opportunity', '../lib/portal_audit',
  '../lib/portal_perms', '../lib/portal_records', '../lib/portal_actions', '../lib/portal_validation',
  '../lib/portal_history', '../lib/portal_docs', '../lib/portal_covers', '../lib/portal_specs', '../lib/portal_ai',
  '../lib/portal_cra', '../lib/portal_quote', '../lib/portal_policy', '../lib/portal_claim'],
(log, identity, portalData, portalFiles, portalLeads, portalVehicle, portalOpp, audit,
  perms, portalRecords, portalActions, valid, history, docs, portalCovers, portalSpecs, portalAi, portalCra, portalQuote, portalPolicy, portalClaim) => {

  const TYPES = perms.TYPES;
  const MODULE = {
    leads: 'Pipeline', prospects: 'Pipeline', customers: 'Pipeline', opportunities: 'Pipeline', specs: 'Pipeline', quotations: 'Pipeline',
    cra: 'Compliance', placing: 'Placement', bills: 'Placement', policies: 'Placement',
    invoices: 'Finance', payments: 'Finance', endorsements: 'Servicing', claims: 'Servicing',
    vehicles: 'Pipeline'
  };
  const isTranType = r => ['leads', 'prospects', 'customers', 'cra', 'endorsements', 'claims'].indexOf(r) === -1;

  function writeJson(response, obj) {
    response.addHeader({ name: 'Content-Type', value: 'application/json' });
    response.addHeader({ name: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' });
    response.addHeader({ name: 'Pragma', value: 'no-cache' });
    response.write(JSON.stringify(obj));
  }
  const ok = (res, data, extra) => writeJson(res, Object.assign({ status: 'ok', data: data }, extra || {}));
  const fail = (res, message, extra) => writeJson(res, Object.assign({ status: 'error', message: message }, extra || {}));
  const who = u => (u ? { id: u.id, name: u.name } : null);

  /** A record the user may see, by the number the portal shows - or an error. */
  function findRow(resource, id, p) {
    if (TYPES.indexOf(resource) === -1) throw new Error('Unknown record type.');
    perms.require(p, 'view', resource, 'open ' + resource);
    const row = portalData.getResource(resource, id, p);
    if (!row) throw new Error(id + ' was not found, or is outside the records your role can see.');
    return row;
  }

  /* ---------------- Lists, filters, one record ---------------- */

  function handleList(res, body, p) {
    const resource = body.resource;
    if (TYPES.indexOf(resource) === -1) { ok(res, null); return; }
    if (!perms.can(p, 'view', resource)) { fail(res, 'Your portal role does not include ' + resource + '.', { denied: true }); return; }
    try {
      const result = portalData.listResource(resource, body.page, body.pageSize, body.filters, p);
      ok(res, result.rows, { hasMore: result.hasMore, page: Number(body.page) || 1 });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data list failed: ' + resource, details: err });
      fail(res, 'Could not load ' + resource + ' from NetSuite.');
    }
  }

  function handleFilterOptions(res, body, p) {
    if (!perms.can(p, 'view', body.resource)) { ok(res, null); return; }
    try { ok(res, portalData.filterOptions(body.resource)); }
    catch (err) { log.error({ title: 'filterOptions failed', details: err }); fail(res, 'Could not load the filter lists.'); }
  }

  /** One list row by its number - for links to records not on the loaded page. */
  function handleGet(res, body, p) {
    if (TYPES.indexOf(body.resource) === -1 || !body.id || !perms.can(p, 'view', body.resource)) { ok(res, null); return; }
    try { ok(res, portalData.getResource(body.resource, body.id, p)); }
    catch (err) { log.error({ title: 'itbs_sl_portal_data get failed', details: err }); fail(res, 'Could not load ' + body.id + '.'); }
  }

  /** Full record page: header, lines, related, next step, history, activity (A4/A1/A8/A9). */
  function handleGetRecord(res, body, p) {
    try {
      const row = findRow(body.resource, body.id, p);
      const det = portalRecords.getRecord(body.resource, row);
      const steps = portalActions.available(body.resource, row, p);
      const hist = history.forRecord(det.nsType, row.nsid, row.id, isTranType(body.resource));
      const activity = docs.listActivity(det.nsType, row.nsid);
      ok(res, {
        row, groups: det.groups, summary: det.summary, subs: det.subs, nsUrl: det.nsUrl, emailTo: det.emailTo,
        next: steps.next, actions: steps.actions, history: hist, activity,
        canPrint: body.resource !== 'leads' && ['cra', 'endorsements', 'claims'].indexOf(body.resource) === -1,
        canEdit: perms.can(p, 'edit', body.resource)
      });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data getRecord failed', details: err });
      fail(res, err.message || 'Could not load ' + body.id + '.');
    }
  }

  /* ---------------- Next-step actions (A1/A6) ---------------- */

  function handleAction(res, body, user, p) {
    let row = null;
    try {
      // A named approver can decide an assessment their record scope would hide.
      row = (body.resource === 'cra' && portalData.myRiskApprovals(p).filter(r => String(r.id) === String(body.id))[0]) ||
        findRow(body.resource, body.id, p);
      const result = portalActions.run(body.resource, row, String(body.action || ''), body.input || {}, p, user);
      audit.write({ action: body.action, module: MODULE[body.resource], ok: true, message: result.message,
        recordType: result.nsType, recordId: result.nsId, user: who(user) });
      ok(res, result);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data action failed: ' + body.action, details: err });
      audit.write({ action: String(body.action || 'action'), module: MODULE[body.resource] || 'Portal', ok: false,
        message: (body.id || '') + ': ' + (err.message || err), recordType: row ? portalActions.NS_TYPE[body.resource] : '',
        recordId: row ? row.nsid : '', user: who(user) });
      fail(res, err.message || 'That step could not be completed.');
    }
  }

  /* ---------------- Print, email, notes/calls/tasks (A9) ---------------- */

  function handlePrint(res, body, user, p) {
    try {
      const row = findRow(body.resource, body.id, p);
      const nsType = portalActions.NS_TYPE[body.resource];
      const doc = docs.print(nsType, row.nsid, row.id);
      audit.write({ action: 'print', module: MODULE[body.resource], ok: true, message: row.id + ' printed (' + doc.name + ')',
        recordType: nsType, recordId: row.nsid, user: who(user) });
      ok(res, { name: doc.name, mime: doc.mime, base64: doc.base64 });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data print failed', details: err });
      fail(res, err.message || 'Could not print ' + body.id + '.');
    }
  }

  function handleEmail(res, body, user, p) {
    let row = null;
    try {
      row = findRow(body.resource, body.id, p);
      const nsType = portalActions.NS_TYPE[body.resource];
      const result = docs.sendEmail(nsType, row.nsid, row.id, body.email || {}, user);
      audit.write({ action: 'sendEmail', module: MODULE[body.resource], ok: true,
        message: row.id + ': ' + result.message, recordType: nsType, recordId: row.nsid, user: who(user) });
      ok(res, result);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data email failed', details: err });
      audit.write({ action: 'sendEmail', module: MODULE[body.resource] || 'Portal', ok: false,
        message: (body.id || '') + ': ' + (err.message || err), user: who(user) });
      fail(res, err.message || 'The email was not sent.');
    }
  }

  function handleActivity(res, body, user, p) {
    try {
      const row = findRow(body.resource, body.id, p);
      const nsType = portalActions.NS_TYPE[body.resource];
      const rec = portalRecords.getRecord(body.resource, row);
      const result = docs.addActivity(nsType, row.nsid, body.activity || {}, user, rec.customerId);
      audit.write({ action: 'add' + ((body.activity && body.activity.kind) || 'Activity'), module: MODULE[body.resource], ok: true,
        message: row.id + ': ' + result.message, recordType: nsType, recordId: row.nsid, user: who(user) });
      ok(res, Object.assign(result, { activity: docs.listActivity(nsType, row.nsid) }));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data activity failed', details: err });
      fail(res, err.message || 'Could not save it.');
    }
  }

  /* ---------------- Audit trail, approvals, roles (A8/A7) ---------------- */

  function handleAuditLog(res, body, p) {
    try {
      const r = history.auditLog(body.filters, body.page, body.pageSize, p);
      ok(res, r.rows, { hasMore: r.hasMore, page: r.page, modules: body.page > 1 ? undefined : history.auditModules() });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data auditLog failed', details: err });
      fail(res, 'Could not load the audit trail.');
    }
  }

  function handleApprovals(res, p) {
    if (!perms.can(p, 'view', 'placing')) { ok(res, []); return; }
    try { ok(res, portalData.pendingApprovals(p)); }
    catch (err) { log.error({ title: 'approvals failed', details: err }); fail(res, 'Could not load the approval queue.'); }
  }

  function handleRoles(res) {
    try { ok(res, perms.listRoles()); }
    catch (err) { log.error({ title: 'roles failed', details: err }); fail(res, 'Could not load the portal roles.'); }
  }

  /* ---------------- Files (attachments) ---------------- */

  // Vehicles Insured have no permission of their own: they follow opportunities.
  const permFor = resource => (resource === 'vehicles' ? 'opportunities' : resource);

  function handleListFiles(res, body, p) {
    if (!body.resource || !body.id) { fail(res, 'Missing resource or record id.'); return; }
    if (!perms.can(p, 'view', permFor(body.resource))) { fail(res, 'Your portal role does not include ' + body.resource + '.'); return; }
    try { ok(res, portalFiles.listRecordFiles(body.resource, body.id)); }   // a lead's or prospect's compliance documents show on its Compliance tab
    catch (err) { log.error({ title: 'itbs_sl_portal_data listFiles failed', details: err }); fail(res, 'Could not load attachments.'); }
  }

  function handleGetFile(res, body, p) {
    if (!body.resource || !body.id || !body.fileId) { fail(res, 'Missing resource, record id or file id.'); return; }
    if (!perms.can(p, 'view', permFor(body.resource))) { fail(res, 'Your portal role does not include ' + body.resource + '.'); return; }
    try { ok(res, portalFiles.getFile(body.resource, body.id, body.fileId)); }
    catch (err) { log.error({ title: 'itbs_sl_portal_data getFile failed', details: err }); fail(res, err.message || 'Could not load file.'); }
  }

  function handleUploadFile(res, body, user, p) {
    if (!body.resource || !body.id || !body.name || !body.dataUri) { fail(res, 'Missing file data.'); return; }
    // A new placing order's files go up with it: whoever may create placing orders may attach to the one they just made.
    const mayAdd = perms.can(p, 'edit', permFor(body.resource)) || (body.resource === 'placing' && perms.can(p, 'create', 'placing')) ||
      (body.resource === 'claims' && perms.can(p, 'create', 'claims'));
    if (!mayAdd) { fail(res, 'Your portal role cannot change ' + body.resource + '.'); return; }
    try {
      const saved = portalFiles.uploadFile(body.resource, body.id, body.name, body.dataUri);
      audit.write({ action: 'uploadFile', module: MODULE[body.resource] || 'Portal', ok: true,
        message: body.id + ': ' + body.name + ' attached', user: who(user) });
      ok(res, saved);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data uploadFile failed', details: err });
      fail(res, err.message || 'Could not save file.');
    }
  }

  /* ---------------- Leads ---------------- */

  function handleUpdateLeadStatus(res, body, user, p) {
    if (!body.id || !body.statusId) { fail(res, 'Missing lead or status.'); return; }
    try {
      findRow('leads', body.id, p);
      perms.require(p, 'edit', 'leads', 'edit leads');
      const result = portalLeads.updateStatus(body.id, body.statusId);
      audit.write({ action: 'updateLeadStatus', module: 'Pipeline', ok: true,
        message: body.id + ' status set to ' + result.status, recordType: 'lead', recordId: result.internalId, user: who(user) });
      ok(res, result);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data updateLeadStatus failed', details: err });
      audit.write({ action: 'updateLeadStatus', module: 'Pipeline', ok: false, message: body.id + ': ' + (err.message || err), user: who(user) });
      fail(res, err.message || 'Could not update the lead status.');
    }
  }

  /**
   * New lead, or on the SIB Prospect Form a new prospect (stage 'PROSPECT',
   * op createProspect) or customer (stage 'CUSTOMER', op createCustomer).
   */
  function handleCreateLead(res, body, user, p, stage) {
    const isCus = stage === 'CUSTOMER';
    const isPro = stage === 'PROSPECT';
    const word = isCus ? 'customer' : isPro ? 'prospect' : 'lead';
    const action = isCus ? 'createCustomer' : isPro ? 'createProspect' : 'createLead';
    if (!body.lead || typeof body.lead !== 'object') { fail(res, 'Missing ' + word + ' details.'); return; }
    try {
      perms.require(p, 'create', isCus ? 'customers' : isPro ? 'prospects' : 'leads', 'create ' + word + 's');
      // A5: NetSuite's duplicate check, before saving. The portal asks the
      // user, then sends force: true to save anyway.
      if (!body.force) {
        const dups = valid.leadDuplicates(body.lead);
        if (dups.length) { ok(res, null, { duplicates: dups }); return; }
      }
      const result = portalLeads.createLead(body.lead, isCus ? 'CUSTOMER' : isPro ? 'PROSPECT' : 'LEAD');
      audit.write({ action, module: 'Pipeline', ok: true,
        message: result.id + ' created (' + result.name + ')' + (body.force ? ' - possible duplicate confirmed' : ''),
        recordType: word, recordId: result.internalId, user: who(user) });
      ok(res, result);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data ' + action + ' failed', details: err });
      audit.write({ action, module: 'Pipeline', ok: false, message: 'Create ' + word + ': ' + (err.message || err), user: who(user) });
      fail(res, err.message || 'Could not create the ' + word + '.');
    }
  }

  /** Which list an edited record is in, from its id: PRO/SIB/... prospects, LEAD/SIB/... leads, else customers. */
  const editResource = id => (/^PRO\//.test(String(id)) ? 'prospects' : /^LEAD\//.test(String(id)) ? 'leads' : 'customers');

  /** Customer Edit: saves the form onto the customer. */
  function handleUpdateCustomer(res, body, user, p) {
    try {
      const rt = editResource(body.id);   // prospects and leads are edited the same way
      const row = findRow(rt, body.id, p);
      perms.require(p, 'edit', rt, 'edit ' + rt);
      const result = portalLeads.updateCustomer(row.id, body.customer || {});
      audit.write({ action: 'updateCustomer', module: 'Pipeline', ok: true, message: row.id + ' updated (' + row.name + ')',
        recordType: rt === 'leads' ? 'lead' : 'customer', recordId: row.nsid, user: who(user) });
      ok(res, Object.assign(result, { row: portalData.getResource(rt, row.id, p) }));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data updateCustomer failed', details: err });
      audit.write({ action: 'updateCustomer', module: 'Pipeline', ok: false, message: String(body.id) + ': ' + (err.message || err), user: who(user) });
      fail(res, err.message || 'Could not save the customer.');
    }
  }

  /* ---------------- Vehicle Insured / opportunity edit ---------------- */

  function handleCreateVehicle(res, body, user, p) {
    if (!body.oppId || !body.values) { fail(res, 'Missing vehicle data.'); return; }
    try {
      findRow('opportunities', body.oppId, p);
      perms.require(p, 'edit', 'opportunities', 'add vehicles to opportunities');
      const saved = portalVehicle.create(body.oppId, body.values);
      audit.write({ action: 'createVehicleInsured', module: 'Pipeline', ok: true,
        message: 'Vehicle Insured ' + saved.name + ' created from ' + body.oppId,
        recordType: 'customrecord_itbs_ins_vehicles', recordId: saved.id, user: who(user) });
      ok(res, saved);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data createVehicle failed', details: err });
      audit.write({ action: 'createVehicleInsured', module: 'Pipeline', ok: false,
        message: (err.message || String(err)) + ' (' + body.oppId + ')', user: who(user) });
      fail(res, err.message || 'Could not save the vehicle.');
    }
  }

  function handleQuoteUpdate(res, body, user, p) {
    if (!body.id || !body.values) { fail(res, 'Missing quotation data.'); return; }
    try {
      const row = findRow('quotations', body.id, p);
      perms.require(p, 'edit', 'quotations', 'edit quotations');
      portalOpp.quoteUpdate(row.nsid, body.values);
      audit.write({ action: 'updateQuotation', module: MODULE.quotations, ok: true,
        message: 'Quotation ' + body.id + ' updated', recordType: 'estimate', recordId: row.nsid, user: who(user) });
      ok(res, { saved: true });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data quoteUpdate failed', details: err });
      audit.write({ action: 'updateQuotation', module: MODULE.quotations || 'Pipeline', ok: false,
        message: (err.message || String(err)) + ' (' + body.id + ')', user: who(user) });
      fail(res, err.message || 'Could not save the quotation.');
    }
  }

  function handleOppUpdate(res, body, user, p) {
    if (!body.oppId || !body.values) { fail(res, 'Missing opportunity data.'); return; }
    try {
      findRow('opportunities', body.oppId, p);
      perms.require(p, 'edit', 'opportunities', 'edit opportunities');
      const saved = portalOpp.update(body.oppId, body.values);
      audit.write({ action: 'updateOpportunity', module: 'Pipeline', ok: true,
        message: 'Opportunity ' + body.oppId + ' updated', recordType: 'opportunity', recordId: saved.id, user: who(user) });
      ok(res, portalData.getResource('opportunities', body.oppId, p));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data oppUpdate failed', details: err });
      audit.write({ action: 'updateOpportunity', module: 'Pipeline', ok: false,
        message: (err.message || String(err)) + ' (' + body.oppId + ')', user: who(user) });
      fail(res, err.message || 'Could not save the opportunity.');
    }
  }

  /** New opportunity form (built in the live File Cabinet, merged here): create with lines. */
  function handleOppCreate(res, body, user, p) {
    try {
      perms.require(p, 'create', 'opportunities', 'create opportunities');
      const saved = portalOpp.create(body.values || {}, body.lines || []);
      audit.write({ action: 'createOpportunity', module: 'Pipeline', ok: true,
        message: 'Opportunity ' + saved.tranid + ' created', recordType: 'opportunity', recordId: saved.id, user: who(user) });
      let row = null;
      try { row = portalData.getResource('opportunities', saved.tranid, p); } catch (e) { row = null; }
      ok(res, { id: saved.id, tranid: saved.tranid, row: row });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data oppCreate failed', details: err });
      audit.write({ action: 'createOpportunity', module: 'Pipeline', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not create the opportunity.');
    }
  }

  /** New spec slip form: create the slip (with its premium lines) in NetSuite. */
  function handleSpecCreate(res, body, user, p) {
    try {
      perms.require(p, 'create', 'specs', 'create specification slips');
      if (body.values && body.values.opportunity) findRow('opportunities', body.values.opportunity, p);
      const saved = portalSpecs.create(body.values || {}, body.lines || []);
      audit.write({ action: 'createSpecSlip', module: 'Pipeline', ok: true,
        message: 'Specification slip ' + saved.tranid + ' created', recordType: 'customsale_itbs_ins_specif_slip', recordId: saved.id, user: who(user) });
      let row = null;
      try { row = portalData.getResource('specs', saved.tranid, p); } catch (e) { row = null; }
      ok(res, { id: saved.id, tranid: saved.tranid, row: row });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data specCreate failed', details: err });
      audit.write({ action: 'createSpecSlip', module: 'Pipeline', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not create the specification slip.');
    }
  }

  /** New quotation form: create the estimate (with its item lines) in NetSuite; Created By is the signed-in user. */
  function handleQuoteCreate(res, body, user, p) {
    try {
      perms.require(p, 'create', 'quotations', 'create quotations');
      const v = body.values || {};
      if (v.opportunity) findRow('opportunities', v.opportunity, p);
      if (v.spec) findRow('specs', v.spec, p);
      const saved = portalQuote.create(v, body.lines || [], user && user.id, perms.can(p, 'setSlipWon'));
      audit.write({ action: 'createQuotation', module: 'Pipeline', ok: true,
        message: 'Quotation ' + saved.tranid + ' created', recordType: 'estimate', recordId: saved.id, user: who(user) });
      let row = null;
      try { row = portalData.getResource('quotations', saved.tranid, p); } catch (e) { row = null; }
      ok(res, { id: saved.id, tranid: saved.tranid, row: row });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data quoteCreate failed', details: err });
      audit.write({ action: 'createQuotation', module: 'Pipeline', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not create the quotation.');
    }
  }

  /** New claim (Motor or Non-Motor), with any attachments sent after. */
  function handleClaimCreate(res, body, user, p) {
    try {
      perms.require(p, 'create', 'claims', 'create claims');
      const saved = portalClaim.create(body.values || {});
      audit.write({ action: 'createClaim', module: MODULE.claims || 'Servicing', ok: true,
        message: 'Claim ' + saved.name + ' created', recordType: portalClaim.TYPE, recordId: saved.id, user: who(user) });
      let row = null;
      try { row = portalData.getResource('claims', saved.name, p); } catch (e) { row = null; }
      ok(res, { id: saved.id, name: saved.name, row: row, skipped: saved.skipped });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data claimCreate failed', details: err });
      audit.write({ action: 'createClaim', module: MODULE.claims || 'Servicing', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not create the claim.');
    }
  }

  /** Edit a claim: its current values for the form, then the changes saved back. */
  function handleClaimGet(res, body, p) {
    try {
      perms.require(p, 'edit', 'claims', 'edit claims');
      ok(res, portalClaim.load(body.id));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data claimGet failed', details: err });
      fail(res, err.message || 'Could not load the claim.');
    }
  }

  function handleClaimUpdate(res, body, user, p) {
    try {
      perms.require(p, 'edit', 'claims', 'edit claims');
      const saved = portalClaim.update(body.id, body.values || {});
      audit.write({ action: 'updateClaim', module: MODULE.claims || 'Servicing', ok: true,
        message: 'Claim ' + saved.name + ' updated', recordType: portalClaim.TYPE, recordId: saved.id, user: who(user) });
      ok(res, { id: saved.id, name: saved.name, skipped: saved.skipped });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data claimUpdate failed', details: err });
      audit.write({ action: 'updateClaim', module: MODULE.claims || 'Servicing', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not save the claim.');
    }
  }

  /** New insurance policy (Motor or Non-Motor form), with any attachments sent after. */
  function handlePolicyCreate(res, body, user, p) {
    try {
      perms.require(p, 'create', 'policies', 'create policies');
      const v = body.values || {};
      if (v.quote) findRow('quotations', v.quote, p);
      if (v.po) findRow('placing', v.po, p);
      const saved = portalPolicy.create(v, body.lines || [], user && user.id);
      audit.write({ action: 'createPolicy', module: 'Placement', ok: true,
        message: 'Policy ' + saved.tranid + ' created', recordType: portalPolicy.TYPE, recordId: saved.id, user: who(user) });
      let row = null;
      try { row = portalData.getResource('policies', saved.tranid, p); } catch (e) { row = null; }
      ok(res, { id: saved.id, tranid: saved.tranid, row: row });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data policyCreate failed', details: err });
      audit.write({ action: 'createPolicy', module: 'Placement', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not create the policy.');
    }
  }

  /** Edit a saved policy: every field on its form and, when sent, its items. */
  function handlePolicyUpdate(res, body, user, p) {
    if (!body.id || !body.values) { fail(res, 'Missing policy data.'); return; }
    try {
      findRow('policies', body.id, p);
      perms.require(p, 'edit', 'policies', 'edit policies');
      const v = body.values;
      if (v.quote) findRow('quotations', v.quote, p);
      if (v.po) findRow('placing', v.po, p);
      const saved = portalPolicy.update(body.id, v, body.lines, user && user.id);
      audit.write({ action: 'updatePolicy', module: 'Placement', ok: true,
        message: 'Policy ' + body.id + ' updated', recordType: portalPolicy.TYPE, recordId: saved.id, user: who(user) });
      ok(res, portalData.getResource('policies', body.id, p));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data policyUpdate failed', details: err });
      audit.write({ action: 'updatePolicy', module: 'Placement', ok: false, message: (err.message || String(err)) + ' (' + body.id + ')', user: who(user) });
      fail(res, err.message || 'Could not save the policy.');
    }
  }

  /** New risk assessment: High goes for approval; otherwise it's approved and ticks CRA Completed on the client. */
  function handleCraCreate(res, body, user, p) {
    try {
      perms.require(p, 'create', 'cra', 'create risk assessments');
      const saved = portalCra.create(body.values || {}, body.lines || []);
      audit.write({ action: 'createCra', module: 'Compliance', ok: true,
        message: 'Risk assessment ' + saved.name + ' created: ' + saved.total + ' (' + saved.level + '), ' + saved.status +
          (saved.craTicked ? '; CRA Completed ticked on the client' : ''),
        recordType: portalCra.TYPE, recordId: saved.nsid, user: who(user) });
      let row = null;
      try { row = portalData.getResource('cra', saved.name, p); } catch (e) { row = null; }
      ok(res, Object.assign({ row: row }, saved));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data craCreate failed', details: err });
      audit.write({ action: 'createCra', module: 'Compliance', ok: false, message: err.message || String(err), user: who(user) });
      fail(res, err.message || 'Could not save the risk assessment.');
    }
  }

  /** Edit a saved spec slip: every field on its form and, when sent, its item lines. */
  function handleSpecUpdate(res, body, user, p) {
    if (!body.id || !body.values) { fail(res, 'Missing specification slip data.'); return; }
    try {
      findRow('specs', body.id, p);
      perms.require(p, 'edit', 'specs', 'edit specification slips');
      const saved = portalSpecs.update(body.id, body.values, body.lines);
      audit.write({ action: 'updateSpecSlip', module: 'Pipeline', ok: true,
        message: 'Specification slip ' + body.id + ' updated', recordType: 'customsale_itbs_ins_specif_slip', recordId: saved.id, user: who(user) });
      ok(res, portalData.getResource('specs', body.id, p));
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data specUpdate failed', details: err });
      audit.write({ action: 'updateSpecSlip', module: 'Pipeline', ok: false, message: (err.message || String(err)) + ' (' + body.id + ')', user: who(user) });
      fail(res, err.message || 'Could not save the specification slip.');
    }
  }

  /** Read-only ops that only need the right to view a screen. */
  /* ---------------- Cover details / endorsement fleet (A6) ---------------- */

  const COVER_TYPES = ['specs', 'endorsements'];

  /** Save cover details or a fleet line: role + scope checked, audit written either way. */
  function handleCoverSave(res, body, user, p, fleet) {
    const resource = fleet ? 'endorsements' : body.resource;
    const action = fleet ? 'setFleetDetails' : 'setCoverDetails';
    try {
      if (COVER_TYPES.indexOf(resource) === -1) throw new Error('Cover details are only on specification slips and endorsements.');
      const row = findRow(resource, body.id, p);
      perms.require(p, 'edit', resource, 'edit ' + resource);
      const out = fleet ? portalCovers.saveFleet(row, body.values || {}) : portalCovers.save(resource, row, body.lines);
      audit.write({ action, module: MODULE[resource], ok: true, message: out.message,
        recordType: portalRecords.NS_TYPE[resource], recordId: row.nsid, user: who(user) });
      ok(res, out);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data ' + action + ' failed', details: err });
      audit.write({ action, module: MODULE[resource] || 'Pipeline', ok: false,
        message: (err.message || String(err)) + ' (' + body.id + ')', user: who(user) });
      fail(res, err.message || 'Could not save in NetSuite.');
    }
  }

  /* ---------------- Ask AI (N/llm over the user's own records) ---------------- */

  function handleAskAi(res, body, user, p) {
    try {
      const out = portalAi.ask(body, p, user);
      audit.write({ action: 'askAi', module: 'Portal', ok: true,
        message: 'AskIQ (' + out.source + '): ' + String(body.question || '').slice(0, 250), user: who(user) });
      ok(res, out);
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data askAi failed', details: err });
      fail(res, err.message || 'AskIQ could not answer right now.');
    }
  }

  function simple(res, fn, failMsg) {
    try { ok(res, fn()); }
    catch (err) { log.error({ title: 'itbs_sl_portal_data: ' + failMsg, details: err }); fail(res, err.message || failMsg); }
  }

  function onRequest(context) {
    const res = context.response;
    if (context.request.method !== 'POST') { fail(res, 'POST only.'); return; }

    // The browser is never trusted for identity - same rule as the index
    // Suitelet. No sibauth cookie and no native session both mean 401.
    const user = identity.resolveIdentity(context);
    if (!user) { fail(res, 'Not authenticated. Please sign in again.'); return; }

    let body = {};
    try { body = context.request.body ? JSON.parse(context.request.body) : {}; }
    catch (err) { fail(res, 'Malformed request body.'); return; }

    // A7: the role's rights, read fresh on every request.
    const p = perms.forUser(user);
    const needView = t => { if (!perms.can(p, 'view', t)) throw new Error('Your portal role does not include ' + t + '.'); };

    switch (body.op) {
      case 'perms': ok(res, perms.forBrowser(p)); return;
      case 'list': handleList(res, body, p); return;
      case 'filterOptions': handleFilterOptions(res, body, p); return;
      case 'get': handleGet(res, body, p); return;
      case 'getRecord': handleGetRecord(res, body, p); return;
      case 'action': handleAction(res, body, user, p); return;
      case 'placingForm': simple(res, () => portalActions.placingForm(findRow('quotations', body.id, p), p), 'Could not load the placing order details.'); return;
      case 'print': handlePrint(res, body, user, p); return;
      case 'sendEmail': handleEmail(res, body, user, p); return;
      case 'addActivity': handleActivity(res, body, user, p); return;
      case 'auditLog': handleAuditLog(res, body, p); return;
      case 'approvals': handleApprovals(res, p); return;
      case 'riskApprovals': simple(res, () => portalData.myRiskApprovals(p), 'Could not load your risk approvals.'); return;
      case 'billDraft': simple(res, () => portalActions.billDraft(findRow('placing', body.id, p), p), 'Could not prepare the vendor bill.'); return;
      case 'riskReview': simple(res, () => portalData.riskReview(body.id, p), 'Could not load the risk assessment.'); return;
      case 'roles': handleRoles(res); return;
      case 'listFiles': handleListFiles(res, body, p); return;
      case 'getFile': handleGetFile(res, body, p); return;
      case 'uploadFile': handleUploadFile(res, body, user, p); return;
      case 'leadStatuses': simple(res, () => { needView('leads'); return portalLeads.listStatuses(); }, 'Could not load lead statuses from NetSuite.'); return;
      case 'updateLeadStatus': handleUpdateLeadStatus(res, body, user, p); return;
      case 'leadFormOptions': simple(res, () => { needView('leads'); return portalLeads.formOptions(); }, 'Could not load the lead form lists from NetSuite.'); return;
      case 'createLead': handleCreateLead(res, body, user, p); return;
      case 'prospectFormOptions': simple(res, () => { needView('prospects'); return portalLeads.formOptions('PROSPECT'); }, 'Could not load the prospect form lists from NetSuite.'); return;
      case 'createProspect': handleCreateLead(res, body, user, p, 'PROSPECT'); return;
      case 'customerFormOptions': simple(res, () => { needView('customers'); return portalLeads.formOptions('CUSTOMER'); }, 'Could not load the customer form lists from NetSuite.'); return;
      case 'createCustomer': handleCreateLead(res, body, user, p, 'CUSTOMER'); return;
      case 'customerEdit': simple(res, () => { const rt = editResource(body.id); const row = findRow(rt, body.id, p); perms.require(p, 'edit', rt, 'edit ' + rt); return portalLeads.customerEditData(row.id); }, 'Could not load the customer for editing.'); return;
      case 'customerUpdate': handleUpdateCustomer(res, body, user, p); return;
      case 'customerCompliance': simple(res, () => {
        const rt = editResource(body.id);   // a customer's, or a prospect's (saved with a new prospect or while editing one)
        const row = findRow(rt, body.id, p);
        if (!(rt === 'prospects' && perms.can(p, 'create', 'prospects'))) perms.require(p, 'edit', rt, 'edit ' + rt);
        const r = portalLeads.saveCompliance(row.id, body.lines);
        audit.write({ action: 'customerCompliance', module: 'Pipeline', ok: true, message: row.id + ': compliance items saved', recordType: 'customer', recordId: row.nsid, user: who(user) });
        return r;
      }, 'Could not save the compliance items.'); return;
      // New lead: its Compliance items, sent once the lead has been created.
      case 'leadCompliance': simple(res, () => {
        const row = findRow('leads', body.id, p);
        // Saved with a new lead, or while editing one.
        if (!perms.can(p, 'create', 'leads')) perms.require(p, 'edit', 'leads', 'edit leads');
        const r = portalLeads.saveLeadCompliance(row.id, body.lines);
        audit.write({ action: 'leadCompliance', module: 'Pipeline', ok: true, message: row.id + ': ' + r.saved + ' compliance item(s) saved', recordType: 'lead', recordId: row.nsid, user: who(user) });
        return r;
      }, 'Could not save the compliance items.'); return;
      case 'leadRelated': simple(res, () => { findRow('leads', body.id, p); return portalLeads.related(body.id); }, "Could not load the lead's opportunities and activities."); return;
      case 'vehiclePrefill': simple(res, () => { findRow('opportunities', body.oppId, p); return portalVehicle.prefill(body.oppId); }, 'Could not load the opportunity.'); return;
      case 'allVehicles': simple(res, () => { needView('opportunities'); return portalVehicle.listAll(body.q, body.page, body.pageSize, { make: body.make, model: body.model }); }, 'Could not load the vehicles from NetSuite.'); return;
      case 'vehicleOppOptions': simple(res, () => { needView('opportunities'); return portalVehicle.oppOptions(); }, 'Could not load the opportunities.'); return;
      case 'vehicleFilterOptions': simple(res, () => { needView('opportunities'); return portalVehicle.filterOptions(body.make); }, 'Could not load the vehicle filters.'); return;
      case 'vehicleOptions': simple(res, () => { needView('opportunities'); return portalVehicle.options(body.list, body.parent); }, 'Could not load options.'); return;
      case 'listVehicles': simple(res, () => { findRow('opportunities', body.oppId, p); return portalVehicle.listForOpportunity(body.oppId); }, 'Could not load vehicles insured.'); return;
      case 'createVehicle': handleCreateVehicle(res, body, user, p); return;
      case 'printVehicle': simple(res, () => {
        needView('opportunities');
        const doc = portalVehicle.printPdf(body.id);
        audit.write({ action: 'print', module: 'Pipeline', ok: true, message: 'Vehicle ' + body.id + ' printed (' + doc.name + ')', user: who(user) });
        return doc;
      }, 'Could not print the vehicle.'); return;
      case 'getVehicle': simple(res, () => { needView('opportunities'); const v = portalVehicle.get(body.id); if (!v) throw new Error('Vehicle not found.'); return v; }, 'Could not load the vehicle.'); return;
      case 'oppEdit': simple(res, () => { findRow('opportunities', body.oppId, p); perms.require(p, 'edit', 'opportunities', 'edit opportunities'); return portalOpp.editData(body.oppId); }, 'Could not open the opportunity for editing.'); return;
      case 'oppUpdate': handleOppUpdate(res, body, user, p); return;
      case 'quoteEdit': simple(res, () => { const row = findRow('quotations', body.id, p); perms.require(p, 'edit', 'quotations', 'edit quotations'); return portalOpp.quoteEditData(row.nsid); }, 'Could not open the quotation for editing.'); return;
      case 'quoteUpdate': handleQuoteUpdate(res, body, user, p); return;
      case 'oppCreateOptions': simple(res, () => { perms.require(p, 'create', 'opportunities', 'create opportunities'); return portalOpp.createOptions(); }, 'Could not load the form lists.'); return;
      case 'entityOptions': simple(res, () => { needView('opportunities'); return portalOpp.listEntities(); }, 'Could not load the leads and prospects.'); return;
      case 'searchEntities': simple(res, () => { needView('opportunities'); return portalOpp.searchEntities(body.q); }, 'Could not search leads.'); return;
      case 'itemOptions': simple(res, () => { needView('opportunities'); return portalOpp.itemOptions(); }, 'Could not load items.'); return;
      case 'oppCreate': handleOppCreate(res, body, user, p); return;
      case 'specFormOptions': simple(res, () => { perms.require(p, 'create', 'specs', 'create specification slips'); return portalSpecs.formOptions(); }, 'Could not load the slip form lists from NetSuite.'); return;
      case 'specFromOpp': simple(res, () => { findRow('opportunities', body.id, p); perms.require(p, 'create', 'specs', 'create specification slips'); return portalSpecs.fromOpportunity(body.id); }, 'Could not read the opportunity from NetSuite.'); return;
      case 'specInsurers': simple(res, () => { needView('specs'); return portalSpecs.insurerOptions(); }, 'Could not load the insurers.'); return;
      case 'specCreate': handleSpecCreate(res, body, user, p); return;
      case 'quoteFormOptions': simple(res, () => { perms.require(p, 'create', 'quotations', 'create quotations'); return portalQuote.formOptions(); }, 'Could not load the quotation form lists from NetSuite.'); return;
      case 'quoteLinks': simple(res, () => {
        perms.require(p, 'create', 'quotations', 'create quotations');
        if (body.opportunity) findRow('opportunities', body.opportunity, p);
        if (body.spec) findRow('specs', body.spec, p);
        return portalQuote.links({ entity: body.entity, opportunity: body.opportunity, spec: body.spec });
      }, 'Could not read the opportunity or slip from NetSuite.'); return;
      case 'quoteCreate': handleQuoteCreate(res, body, user, p); return;
      case 'policyFormOptions': simple(res, () => { if (!perms.can(p, 'create', 'policies')) perms.require(p, 'edit', 'policies', 'create or edit policies'); return portalPolicy.formOptions(); }, 'Could not load the policy form lists from NetSuite.'); return;
      case 'policyLinks': simple(res, () => {
        if (!perms.can(p, 'create', 'policies')) perms.require(p, 'edit', 'policies', 'create or edit policies');
        if (body.quote) findRow('quotations', body.quote, p);
        if (body.po) findRow('placing', body.po, p);
        return portalPolicy.links({ customer: body.customer, quote: body.quote, po: body.po, vehicle: body.vehicle });
      }, 'Could not read the customer, quotation or vehicle from NetSuite.'); return;
      case 'policyCreate': handlePolicyCreate(res, body, user, p); return;
      case 'policyEdit': simple(res, () => { findRow('policies', body.id, p); perms.require(p, 'edit', 'policies', 'edit policies'); return portalPolicy.editData(body.id); }, 'Could not open the policy for editing.'); return;
      case 'policyUpdate': handlePolicyUpdate(res, body, user, p); return;
      case 'claimFormOptions': simple(res, () => { perms.require(p, 'create', 'claims', 'create claims'); return portalClaim.formOptions(); }, 'Could not load the claim form lists from NetSuite.'); return;
      case 'claimInsured': simple(res, () => { perms.require(p, 'create', 'claims', 'create claims'); return portalClaim.insured(body.customer, body.type); }, 'Could not load this client\'s policies.'); return;
      case 'claimPolicy': simple(res, () => { perms.require(p, 'create', 'claims', 'create claims'); return portalClaim.policy(body.policy); }, 'Could not load the policy from NetSuite.'); return;
      case 'claimCreate': handleClaimCreate(res, body, user, p); return;
      case 'claimGet': handleClaimGet(res, body, p); return;
      case 'claimUpdate': handleClaimUpdate(res, body, user, p); return;
      case 'craFormOptions': simple(res, () => { perms.require(p, 'create', 'cra', 'create risk assessments'); return portalCra.formOptions(); }, 'Could not load the risk assessment lists from NetSuite.'); return;
      case 'craQuestions': simple(res, () => { perms.require(p, 'create', 'cra', 'create risk assessments'); return portalCra.questions(body.profile); }, 'Could not load the risk profile questions from NetSuite.'); return;
      case 'craCreate': handleCraCreate(res, body, user, p); return;
      case 'specEdit': simple(res, () => { findRow('specs', body.id, p); perms.require(p, 'edit', 'specs', 'edit specification slips'); return portalSpecs.editData(body.id); }, 'Could not open the slip for editing.'); return;
      case 'specUpdate': handleSpecUpdate(res, body, user, p); return;
      case 'oppFilterOptions': simple(res, () => { needView('opportunities'); return portalOpp.filterOptions(); }, 'Could not load filters.'); return;
      case 'coverOptions': simple(res, () => { if (COVER_TYPES.indexOf(body.resource) === -1) throw new Error('Cover details are only on specification slips and endorsements.'); return portalCovers.options(body.resource, findRow(body.resource, body.id, p)); }, 'Could not load the cover lists from NetSuite.'); return;
      case 'coverList': simple(res, () => { if (COVER_TYPES.indexOf(body.resource) === -1) throw new Error('Unknown record type.'); findRow(body.resource, body.id, p); return portalCovers.covers(body.policyType, body.coverType); }, 'Could not load the covers.'); return;
      case 'saveCovers': handleCoverSave(res, body, user, p, false); return;
      case 'fleetOptions': simple(res, () => portalCovers.fleetOptions(findRow('endorsements', body.id, p)), 'Could not load the fleets.'); return;
      case 'fleetVehicles': simple(res, () => portalCovers.fleetVehicles(findRow('endorsements', body.id, p), body.fleet), 'Could not load the vehicles.'); return;
      case 'saveFleet': handleCoverSave(res, body, user, p, true); return;
      case 'askAi': handleAskAi(res, body, user, p); return;
      case 'audit':
        // A note from the portal itself (e.g. a screen action with no NetSuite write).
        audit.write({ action: String(body.action || 'portal').slice(0, 290), module: String(body.module || 'Portal').slice(0, 60), ok: true, user: who(user) });
        ok(res, true); return;
      default: fail(res, 'Unsupported operation.');
    }
  }

  return { onRequest };
});
