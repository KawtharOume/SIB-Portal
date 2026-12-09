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
        '../lib/portal_leads', '../lib/portal_audit'],
(log, identity, portalData, portalFiles, portalLeads, audit) => {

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
      const result = portalData.listResource(resource, body.page, body.pageSize);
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

  function handleLeadStatuses(response) {
    try {
      writeJson(response, { status: 'ok', data: portalLeads.listStatuses() });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data leadStatuses failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load lead statuses from NetSuite.' });
    }
  }

  function handleUpdateLeadStatus(response, body, user) {
    if (!body.id || !body.statusId) {
      writeJson(response, { status: 'error', message: 'Missing lead or status.' });
      return;
    }
    try {
      const result = portalLeads.updateStatus(body.id, body.statusId);
      audit.write({ action: 'updateLeadStatus', module: 'Pipeline', ok: true,
        message: body.id + ' status set to ' + result.status,
        recordType: 'lead', recordId: result.internalId, user: user });
      writeJson(response, { status: 'ok', data: result });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data updateLeadStatus failed', details: err });
      audit.write({ action: 'updateLeadStatus', module: 'Pipeline', ok: false,
        message: body.id + ': ' + (err.message || err), user: user });
      writeJson(response, { status: 'error', message: err.message || 'Could not update the lead status.' });
    }
  }

  function handleLeadFormOptions(response) {
    try {
      writeJson(response, { status: 'ok', data: portalLeads.formOptions() });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data leadFormOptions failed', details: err });
      writeJson(response, { status: 'error', message: 'Could not load the lead form lists from NetSuite.' });
    }
  }

  function handleCreateLead(response, body, user) {
    if (!body.lead || typeof body.lead !== 'object') {
      writeJson(response, { status: 'error', message: 'Missing lead details.' });
      return;
    }
    try {
      const result = portalLeads.createLead(body.lead);
      audit.write({ action: 'createLead', module: 'Pipeline', ok: true,
        message: result.id + ' created (' + result.name + ')',
        recordType: 'lead', recordId: result.internalId, user: user });
      writeJson(response, { status: 'ok', data: result });
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_data createLead failed', details: err });
      audit.write({ action: 'createLead', module: 'Pipeline', ok: false,
        message: 'Create lead: ' + (err.message || err), user: user });
      writeJson(response, { status: 'error', message: err.message || 'Could not create the lead.' });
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
    if (body.op === 'leadStatuses') { handleLeadStatuses(response); return; }
    if (body.op === 'updateLeadStatus') { handleUpdateLeadStatus(response, body, user); return; }
    if (body.op === 'leadFormOptions') { handleLeadFormOptions(response); return; }
    if (body.op === 'createLead') { handleCreateLead(response, body, user); return; }

    writeJson(response, { status: 'error', message: 'Unsupported operation.' });
  }

  return { onRequest };
});
