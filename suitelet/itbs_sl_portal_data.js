/**
 * SIB Operations Portal - live data Suitelet.
 * Backs portal.html's CONFIG.dataUrl - list/file ops, called from the
 * browser via post()/postFull() once the index Suitelet's bootstrap
 * supplies this Suitelet's URL as bootstrap.dataUrl.
 *
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
define(['N/log', '../lib/portal_identity', '../lib/portal_data', '../lib/portal_files',
  '../lib/portal_vehicle', '../lib/portal_audit', '../lib/portal_opportunity'],
(log, identity, portalData, portalFiles, portalVehicle, audit, portalOpp) => {

  const RESOURCES_HERE = ['leads', 'prospects', 'opportunities', 'quotations'];

  function writeJson(response, obj) {
    response.addHeader({ name: 'Content-Type', value: 'application/json' });
    response.addHeader({ name: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' });
    response.addHeader({ name: 'Pragma', value: 'no-cache' });
    response.write(JSON.stringify(obj));
  }

  function handleList(response, body) {
    const resource = body.resource;
    if (RESOURCES_HERE.indexOf(resource) === -1) {
      // Not one of the 4 wired up yet - portal.html's UNWIRED_TYPES note
      // covers everything else; this is a quiet no-op, not an error, since
      // refresh() may eventually be called for any stage.
      writeJson(response, { status: 'ok', data: null });
      return;
    }
    try {
      const result = portalData.listResource(resource, body.page, body.pageSize, body.filters);
      writeJson(response, { status: 'ok', data: result.rows, hasMore: result.hasMore, page: Number(body.page) || 1 });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data list failed: ' + resource, details: err });
      writeJson(response, { status: 'error', message: 'Could not load ' + resource + ' from NetSuite.' });
    }
  }

  function handleListFiles(response, body) {
    if (!body.resource || !body.id) {
      writeJson(response, { status: 'error', message: 'Missing resource or record id.' });
      return;
    }
    try {
      const files = portalFiles.listAttachedFiles(body.resource, body.id);
      writeJson(response, { status: 'ok', data: files });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data listFiles failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load attachments.' });
    }
  }

  function handleGetFile(response, body) {
    if (!body.resource || !body.id || !body.fileId) {
      writeJson(response, { status: 'error', message: 'Missing resource, record id or file id.' });
      return;
    }
    try {
      const fileData = portalFiles.getFile(body.resource, body.id, body.fileId);
      writeJson(response, { status: 'ok', data: fileData });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data getFile failed', details: err });
      writeJson(response, { status: 'error', message: err.message || 'Could not load file.' });
    }
  }

  function handleUploadFile(response, body, user) {
    if (!body.resource || !body.id || !body.name || !body.dataUri) {
      writeJson(response, { status: 'error', message: 'Missing file data.' });
      return;
    }
    try {
      const saved = portalFiles.uploadFile(body.resource, body.id, body.name, body.dataUri);
      writeJson(response, { status: 'ok', data: saved });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data uploadFile failed', details: err });
      writeJson(response, { status: 'error', message: err.message || 'Could not save file.' });
    }
  }

  /* ---------------- Vehicle Insured (from a Motor opportunity) ---------------- */

  function handleVehiclePrefill(response, body) {
    if (!body.oppId) { writeJson(response, { status: 'error', message: 'Missing opportunity.' }); return; }
    try {
      writeJson(response, { status: 'ok', data: portalVehicle.prefill(body.oppId) });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data vehiclePrefill failed', details: err });
      writeJson(response, { status: 'error', message: err.message || 'Could not load the opportunity.' });
    }
  }

  function handleVehicleOptions(response, body) {
    try {
      writeJson(response, { status: 'ok', data: portalVehicle.options(body.list, body.parent) });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data vehicleOptions failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load options.' });
    }
  }

  function handleListVehicles(response, body) {
    if (!body.oppId) { writeJson(response, { status: 'error', message: 'Missing opportunity.' }); return; }
    try {
      writeJson(response, { status: 'ok', data: portalVehicle.listForOpportunity(body.oppId) });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data listVehicles failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load vehicles insured.' });
    }
  }

  function handleCreateVehicle(response, body, user) {
    if (!body.oppId || !body.values) { writeJson(response, { status: 'error', message: 'Missing vehicle data.' }); return; }
    const who = user ? { id: user.id, name: user.name } : null;
    try {
      const saved = portalVehicle.create(body.oppId, body.values);
      audit.write({ action: 'createVehicleInsured', module: 'Pipeline', ok: true,
        message: 'Vehicle Insured ' + saved.name + ' created from ' + body.oppId,
        recordType: 'customrecord_itbs_ins_vehicles', recordId: saved.id, user: who });
      writeJson(response, { status: 'ok', data: saved });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data createVehicle failed', details: err });
      audit.write({ action: 'createVehicleInsured', module: 'Pipeline', ok: false,
        message: (err.message || String(err)) + ' (' + body.oppId + ')', user: who });
      writeJson(response, { status: 'error', message: err.message || 'Could not save the vehicle.' });
    }
  }

  /** One record by the id the portal shows - for links to records not on the loaded page. */
  function handleGet(response, body) {
    if (RESOURCES_HERE.indexOf(body.resource) === -1 || !body.id) {
      writeJson(response, { status: 'ok', data: null });
      return;
    }
    try {
      writeJson(response, { status: 'ok', data: portalData.getResource(body.resource, body.id) });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data get failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load ' + body.id + '.' });
    }
  }

  function handleGetVehicle(response, body) {
    if (!body.id) { writeJson(response, { status: 'error', message: 'Missing vehicle.' }); return; }
    try {
      const v = portalVehicle.get(body.id);
      if (!v) { writeJson(response, { status: 'error', message: 'Vehicle not found.' }); return; }
      writeJson(response, { status: 'ok', data: v });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data getVehicle failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load the vehicle.' });
    }
  }

  function handleOppEdit(response, body) {
    if (!body.oppId) { writeJson(response, { status: 'error', message: 'Missing opportunity.' }); return; }
    try {
      writeJson(response, { status: 'ok', data: portalOpp.editData(body.oppId) });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data oppEdit failed', details: err });
      writeJson(response, { status: 'error', message: err.message || 'Could not open the opportunity for editing.' });
    }
  }

  function handleOppUpdate(response, body, user) {
    if (!body.oppId || !body.values) { writeJson(response, { status: 'error', message: 'Missing opportunity data.' }); return; }
    const who = user ? { id: user.id, name: user.name } : null;
    try {
      const saved = portalOpp.update(body.oppId, body.values);
      audit.write({ action: 'updateOpportunity', module: 'Pipeline', ok: true,
        message: 'Opportunity ' + body.oppId + ' updated', recordType: 'opportunity', recordId: saved.id, user: who });
      writeJson(response, { status: 'ok', data: portalData.getResource('opportunities', body.oppId) });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data oppUpdate failed', details: err });
      audit.write({ action: 'updateOpportunity', module: 'Pipeline', ok: false,
        message: (err.message || String(err)) + ' (' + body.oppId + ')', user: who });
      writeJson(response, { status: 'error', message: err.message || 'Could not save the opportunity.' });
    }
  }

  function handleOppCreate(response, body, user) {
    const who = user ? { id: user.id, name: user.name } : null;
    try {
      const saved = portalOpp.create(body.values || {}, body.lines || []);
      audit.write({ action: 'createOpportunity', module: 'Pipeline', ok: true,
        message: 'Opportunity ' + saved.tranid + ' created', recordType: 'opportunity', recordId: saved.id, user: who });
      let row = null;
      try { row = portalData.getResource('opportunities', saved.tranid); } catch (e) { row = null; }
      writeJson(response, { status: 'ok', data: { id: saved.id, tranid: saved.tranid, row: row } });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data oppCreate failed', details: err });
      audit.write({ action: 'createOpportunity', module: 'Pipeline', ok: false,
        message: err.message || String(err), user: who });
      writeJson(response, { status: 'error', message: err.message || 'Could not create the opportunity.' });
    }
  }

  function onRequest(context) {
    const response = context.response;

    if (context.request.method !== 'POST') {
      writeJson(response, { status: 'error', message: 'POST only.' });
      return;
    }

    // The browser is never trusted for identity - same rule as the index
    // Suitelet. No sibauth cookie and no native session both mean 401.
    const user = identity.resolveIdentity(context);
    if (!user) {
      writeJson(response, { status: 'error', message: 'Not authenticated. Please sign in again.' });
      return;
    }

    let body = {};
    try {
      body = context.request.body ? JSON.parse(context.request.body) : {};
    } catch (err) {
      writeJson(response, { status: 'error', message: 'Malformed request body.' });
      return;
    }

    if (body.op === 'list') { handleList(response, body); return; }
    if (body.op === 'listFiles') { handleListFiles(response, body); return; }
    if (body.op === 'getFile') { handleGetFile(response, body); return; }
    if (body.op === 'uploadFile') { handleUploadFile(response, body, user); return; }
    if (body.op === 'vehiclePrefill') { handleVehiclePrefill(response, body); return; }
    if (body.op === 'vehicleOptions') { handleVehicleOptions(response, body); return; }
    if (body.op === 'listVehicles') { handleListVehicles(response, body); return; }
    if (body.op === 'createVehicle') { handleCreateVehicle(response, body, user); return; }
    if (body.op === 'get') { handleGet(response, body); return; }
    if (body.op === 'getVehicle') { handleGetVehicle(response, body); return; }
    if (body.op === 'oppEdit') { handleOppEdit(response, body); return; }
    if (body.op === 'oppUpdate') { handleOppUpdate(response, body, user); return; }
    if (body.op === 'oppFilterOptions') {
      try { writeJson(response, { status: 'ok', data: portalOpp.filterOptions() }); }
      catch (err) { log.error({ title: 'oppFilterOptions failed', details: err }); writeJson(response, { status: 'error', message: 'Could not load filters.' }); }
      return;
    }

    if (body.op === 'oppCreateOptions') {
      try { writeJson(response, { status: 'ok', data: portalOpp.createOptions() }); }
      catch (err) { log.error({ title: 'oppCreateOptions failed', details: err }); writeJson(response, { status: 'error', message: 'Could not load the form lists.' }); }
      return;
    }
    if (body.op === 'searchEntities') {
      try { writeJson(response, { status: 'ok', data: portalOpp.searchEntities(body.q) }); }
      catch (err) { log.error({ title: 'searchEntities failed', details: err }); writeJson(response, { status: 'error', message: 'Could not search leads.' }); }
      return;
    }
    if (body.op === 'oppCreate') { handleOppCreate(response, body, user); return; }
    if (body.op === 'itemOptions') {
      try { writeJson(response, { status: 'ok', data: portalOpp.itemOptions() }); }
      catch (err) { log.error({ title: 'itemOptions failed', details: err }); writeJson(response, { status: 'error', message: 'Could not load items.' }); }
      return;
    }

    writeJson(response, { status: 'error', message: 'Unsupported operation.' });
  }

  return { onRequest };
});
