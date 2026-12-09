/**
 * Lead status editing for the portal - lists the account's own customer
 * statuses (Setup > Sales > Customer Statuses) and sets one on a lead.
 *
 * Labels are built as "<Stage>-<name>" (e.g. "Lead-00-Unqualified") to
 * match what BUILTIN.DF(entitystatus) returns in portal_data's list query,
 * so the portal can match a lead's current status text to an option here.
 *
 * Only Lead-stage statuses are offered and accepted - moving a lead on to
 * Prospect/Customer is done through the portal's own conversion flow.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  function stageLabel(stage) {
    const s = String(stage || '');
    return s.charAt(0) + s.slice(1).toLowerCase();
  }

  function shapeStatus(r) {
    return {
      id: String(r.id),
      name: r.name,
      stage: r.stage,
      label: stageLabel(r.stage) + '-' + r.name
    };
  }

  /** Active Lead-stage customer statuses, by name (00-, 01-, ...). */
  function listStatuses() {
    const rows = query.runSuiteQL({
      query: "SELECT id, name, stage FROM customerstatus WHERE isinactive = 'F' AND stage = 'LEAD' ORDER BY name"
    }).asMappedResults();
    return rows.map(shapeStatus);
  }

  /**
   * The portal's display id ("LEAD/SIB/3567") back to the lead's internal
   * id. Resolved here rather than trusted from the browser, and limited to
   * active records still at the Lead stage.
   */
  function resolveLead(displayId) {
    const entityId = String(displayId || '').replace(/^LEAD\/SIB\//, '');
    if (!entityId) return null;
    const rows = query.runSuiteQL({
      query: "SELECT id FROM customer WHERE entityid = ? AND stage = 'LEAD' AND isinactive = 'F'",
      params: [entityId]
    }).asMappedResults();
    return rows.length ? { id: rows[0].id, entityId } : null;
  }

  /**
   * @param {string} displayId e.g. "LEAD/SIB/3567"
   * @param {string|number} statusId customerstatus internal id
   * @returns {{status: string, stage: string, entityId: string}}
   */
  function updateStatus(displayId, statusId) {
    const lead = resolveLead(displayId);
    if (!lead) throw new Error('Lead ' + displayId + ' was not found, or is no longer a lead.');

    const status = listStatuses().filter(s => s.id === String(statusId))[0];
    if (!status) throw new Error('That is not an available lead status in NetSuite.');

    record.submitFields({
      type: record.Type.LEAD,
      id: lead.id,
      values: { entitystatus: status.id },
      options: { enableSourcing: true, ignoreMandatoryFields: true }
    });
    log.audit({ title: 'portal_leads.updateStatus', details: displayId + ' -> ' + status.label });
    return { status: status.label, stage: status.stage, entityId: lead.entityId, internalId: lead.id };
  }

  return { listStatuses, updateStatus };
});
