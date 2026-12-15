/**
 * Leads for the portal: creating a lead from the New lead form, the option
 * lists that form needs, and status editing - lists the account's own
 * customer statuses (Setup > Sales > Customer Statuses) and sets one on a lead.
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

  /** Active customer statuses of one stage (LEAD by default, or PROSPECT), by name (00-, 01-, ...). */
  function listStatuses(stage) {
    const st = stage === 'PROSPECT' ? 'PROSPECT' : 'LEAD';
    const rows = query.runSuiteQL({
      query: "SELECT id, name, stage FROM customerstatus WHERE isinactive = 'F' AND stage = ? ORDER BY name",
      params: [st]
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

  /* ------------------------------------------------------------------
     New lead form
     ------------------------------------------------------------------ */

  /**
   * The only fields the portal may set on a new lead, and how to read
   * each one. Anything else in the browser's payload is ignored - the
   * browser never chooses field ids on its own.
   */
  const LEAD_FIELDS = {
    companyname: 'text',
    custentity_itbs_brn_number: 'text',
    custentity_itbs_bussiness_activity: 'text',
    custentity46: 'list',                        // "BUSINESS ACTIVITY" dropdown (lead form, ENH-006/021)
    custentity_itbs_certificate_incoorporate: 'text',
    salutation: 'text',
    firstname: 'text',
    lastname: 'text',
    custentity_itbs_customer_nic_passport_id: 'text',
    custentity_itbs_passportnumber: 'text',
    custentity42_2: 'list',                      // Gender (OCS Gender list)
    custentity_itbs_maiden_name: 'text',
    custentity_itbs_dob: 'date',
    custentity_itbs_ins_occupation: 'list',
    custentity_itbs_nationality: 'list',
    category: 'list',
    entitystatus: 'list',
    leadsource: 'list',
    salesrep: 'list',
    partner: 'list',
    currency: 'list',
    email: 'text',
    mobilephone: 'text',
    phone: 'text',
    homephone: 'text',
    altphone: 'text',
    custentity_itbs_whatsapp_number: 'text',     // "WhatsApp Number" (ENH-027)                            // "Office Number" on corporate leads (ENH-026)
    custentity_itbs_vat_reg_num: 'text',         // "VAT Registration Number"
    vatregnumber: 'text',                        // standard "Tax Reg. Number"
    custentity_itbs_politically_exposed_pe: 'check',
    custentityitbs_ins_cra_completed: 'check',
    custentity_itbs_ins_blacklisted: 'check',
    comments: 'text'
  };

  const COUNTRY_CODES = { 'Mauritius': 'MU' };

  /** Leads no longer show Primary Subsidiary (ENH-011/029): they are saved under this one. */
  const LEAD_SUBSIDIARY_NAME = 'Safelane Insurance Brokers Ltd';

  function leadSubsidiaryId() {
    const row = query.runSuiteQL({
      query: "SELECT id FROM subsidiary WHERE name = ? AND isinactive = 'F'", params: [LEAD_SUBSIDIARY_NAME]
    }).asMappedResults()[0];
    if (!row) throw new Error('Subsidiary ' + LEAD_SUBSIDIARY_NAME + ' was not found in NetSuite.');
    return String(row.id);
  }

  /** Custom form "SIB Prospect Form" (Customization > Forms > Entry Forms). */
  const SIB_PROSPECT_FORM = 1185;

  /** Runs one option query; a list this role can't read comes back empty instead of failing the form. */
  function options(name, sql) {
    try {
      return query.runSuiteQL({ query: sql }).asMappedResults()
        .map(r => ({ id: String(r.id), name: String(r.name) }));
    } catch (e) {
      log.error({ title: 'portal_leads.formOptions ' + name, details: e });
      return [];
    }
  }

  /** Every select on the New lead / New prospect form, from NetSuite's own lists. */
  function formOptions(stage) {
    return {
      entitystatus: listStatuses(stage).map(s => ({ id: s.id, name: s.label })),
      category: options('category', "SELECT id, name FROM customercategory WHERE isinactive = 'F' ORDER BY name"),
      leadsource: options('leadsource', "SELECT id, title AS name FROM campaign WHERE isinactive = 'F' ORDER BY title"),
      salesrep: options('salesrep', "SELECT id, entityid AS name FROM employee WHERE issalesrep = 'T' AND isinactive = 'F' ORDER BY entityid"),
      partner: options('partner', "SELECT id, entityid AS name FROM partner WHERE isinactive = 'F' ORDER BY entityid"),
      subsidiary: options('subsidiary', "SELECT id, name FROM subsidiary WHERE isinactive = 'F' AND iselimination = 'F' ORDER BY name"),
      currency: options('currency', "SELECT id, symbol AS name FROM currency WHERE isinactive = 'F' ORDER BY symbol"),
      custentity46: options('businessactivity', "SELECT id, TRIM(name) AS name FROM customlist_itbs_ins_busi_act WHERE isinactive = 'F' ORDER BY TRIM(name)"),
      custentity42_2: options('gender', "SELECT id, name FROM customlist195 WHERE isinactive = 'F' ORDER BY name"),
      custentity_itbs_nationality: options('nationality', "SELECT id, name FROM customlist_itbs_ins_nationality WHERE isinactive = 'F' ORDER BY name"),
      custentity_itbs_ins_occupation: options('occupation', "SELECT id, name FROM customrecord_itbs_ins_occupation WHERE isinactive = 'F' ORDER BY name")
    };
  }

  function clean(v) { return String(v === undefined || v === null ? '' : v).trim(); }

  /** "2026-12-09" -> Date, or null. */
  function toDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(v));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  /**
   * Creates a lead from the portal's New lead form, or - with stage
   * 'PROSPECT' - a prospect from the New prospect form, on the SIB Prospect Form.
   * @param {Object} payload { isPerson: bool, subsidiary, values: {fieldId: value}, address: {addr1, addr2, city, country} }
   * @param {string} [stage] 'LEAD' (default) or 'PROSPECT'
   * @returns {{id: string, internalId: number, name: string, status: string}}
   */
  function createLead(payload, stage) {
    const isProspect = stage === 'PROSPECT';
    const word = isProspect ? 'prospect' : 'lead';
    const p = payload || {};
    const v = p.values || {};
    const isPerson = p.isPerson === true;

    // Same required fields as the form - checked again here, never trusted.
    // Leads follow the enhancement register: NIC/passport optional (ENH-005),
    // Phone required (ENH-009/024), and a corporate lead needs a contact
    // person and office number (ENH-025/026). Prospects keep their own rules.
    const need = isPerson
      ? [['firstname', 'First name'], ['lastname', 'Last name']]
          .concat(isProspect ? [['custentity_itbs_customer_nic_passport_id', 'NIC or passport number']] : [])
      : [['companyname', 'Company name'], ['custentity_itbs_brn_number', 'BRN']]
          .concat(isProspect ? [] : [['altphone', 'Office number']]);
    if (!isProspect) need.push(['phone', 'Phone']);
    need.concat([['category', 'Category'], ['entitystatus', isProspect ? 'Prospect status' : 'Lead status'], ['currency', 'Currency']]).forEach(([id, label]) => {
      if (!clean(v[id])) throw new Error(label + ' is required.');
    });
    const contactName = clean((p.contact || {}).name).slice(0, 64);
    if (!isProspect && !isPerson && !contactName) throw new Error('Contact person is required.');
    if (!isProspect && !clean(p.subsidiary)) p.subsidiary = leadSubsidiaryId();
    if (!/^\d+$/.test(clean(p.subsidiary))) throw new Error('Primary subsidiary is required.');

    // Statuses of this stage only, as with status edits.
    if (!listStatuses(stage).some(s => s.id === clean(v.entitystatus))) throw new Error('That is not an available ' + word + ' status in NetSuite.');

    const rec = record.create({ type: isProspect ? record.Type.PROSPECT : record.Type.LEAD, isDynamic: true });
    // The custom form goes first: switching form resets the record's fields.
    if (isProspect) rec.setValue({ fieldId: 'customform', value: SIB_PROSPECT_FORM });
    rec.setValue({ fieldId: 'isperson', value: isPerson ? 'T' : 'F' });
    rec.setValue({ fieldId: 'subsidiary', value: Number(p.subsidiary) }); // first: sources currency and other defaults

    // Company-only and individual-only fields never cross over.
    const companyOnly = ['companyname', 'custentity_itbs_brn_number', 'custentity_itbs_bussiness_activity', 'custentity_itbs_certificate_incoorporate', 'altphone'];
    const personOnly = ['salutation', 'firstname', 'lastname', 'custentity_itbs_passportnumber', 'custentity42_2',
      'custentity_itbs_maiden_name', 'custentity_itbs_dob', 'custentity_itbs_ins_occupation', 'custentity_itbs_nationality'];
    const skip = isPerson ? companyOnly : personOnly;

    Object.keys(LEAD_FIELDS).forEach(fieldId => {
      if (skip.indexOf(fieldId) !== -1 || !(fieldId in v)) return;
      const kind = LEAD_FIELDS[fieldId];
      const raw = v[fieldId];
      if (kind === 'check') { rec.setValue({ fieldId, value: raw === true }); return; }
      const val = clean(raw);
      if (!val) return;
      if (kind === 'list') {
        if (!/^\d+$/.test(val)) throw new Error('Invalid value for ' + fieldId + '.');
        rec.setValue({ fieldId, value: Number(val) });
      } else if (kind === 'date') {
        const d = toDate(val);
        if (d) rec.setValue({ fieldId, value: d });
      } else {
        rec.setValue({ fieldId, value: val.slice(0, 300) });
      }
    });

    // Address - NetSuite keeps it as a subrecord on the addressbook sublist.
    const a = p.address || {};
    if (clean(a.addr1) || clean(a.city)) {
      rec.selectNewLine({ sublistId: 'addressbook' });
      rec.setCurrentSublistValue({ sublistId: 'addressbook', fieldId: 'defaultbilling', value: true });
      rec.setCurrentSublistValue({ sublistId: 'addressbook', fieldId: 'defaultshipping', value: true });
      const addr = rec.getCurrentSublistSubrecord({ sublistId: 'addressbook', fieldId: 'addressbookaddress' });
      const cc = COUNTRY_CODES[clean(a.country)];
      if (cc) addr.setValue({ fieldId: 'country', value: cc }); // country first: it resets the address form
      if (clean(a.addr1)) addr.setValue({ fieldId: 'addr1', value: clean(a.addr1).slice(0, 150) });
      if (clean(a.addr2)) addr.setValue({ fieldId: 'addr2', value: clean(a.addr2).slice(0, 150) });
      if (clean(a.city)) addr.setValue({ fieldId: 'city', value: clean(a.city).slice(0, 50) });
      rec.commitLine({ sublistId: 'addressbook' });
    }

    // Leads skip NetSuite's own mandatory flags: the default lead form marks
    // Phone/Mobile Phone mandatory, and Transaction Type
    // (custentity_itbs_cust_transaction_type) is mandatory account-wide but
    // set on no existing lead. The portal's required fields are checked
    // above instead. Prospects keep the SIB Prospect Form's own rules.
    const internalId = rec.save({ enableSourcing: true, ignoreMandatoryFields: !isProspect });
    const row = query.runSuiteQL({
      query: "SELECT entityid, NVL(altname, entityid) AS name, BUILTIN.DF(entitystatus) AS status FROM customer WHERE id = ?",
      params: [internalId]
    }).asMappedResults()[0] || {};
    log.audit({ title: 'portal_leads.createLead', details: (isProspect ? 'Prospect ' : 'Lead ') + row.entityid + ' (' + internalId + ')' });

    // Corporate lead: the contact person becomes a NetSuite contact linked to
    // the lead (ENH-025). Best effort - the lead is already saved.
    let contactSaved = null;
    if (!isProspect && !isPerson && contactName) {
      contactSaved = createContact(internalId, Number(p.subsidiary), contactName, clean(v.altphone));
    }
    return { id: (isProspect ? 'PRO/SIB/' : 'LEAD/SIB/') + row.entityid, internalId, name: row.name, status: row.status, contactSaved };
  }

  /** A contact named `name` on the lead `companyId`; true if saved. */
  function createContact(companyId, subsidiary, name, officePhone) {
    try {
      const parts = name.split(/\s+/);
      const c = record.create({ type: record.Type.CONTACT, isDynamic: true });
      c.setValue({ fieldId: 'subsidiary', value: subsidiary });
      c.setValue({ fieldId: 'company', value: Number(companyId) });
      if (parts.length > 1) {
        c.setValue({ fieldId: 'firstname', value: parts.slice(0, -1).join(' ') });
        c.setValue({ fieldId: 'lastname', value: parts[parts.length - 1] });
      } else {
        c.setValue({ fieldId: 'firstname', value: name });
      }
      if (officePhone) c.setValue({ fieldId: 'officephone', value: officePhone.slice(0, 32) });
      c.save({ enableSourcing: true, ignoreMandatoryFields: true });
      return true;
    } catch (err) {
      log.error({ title: 'portal_leads.createContact failed for lead ' + companyId, details: err });
      return false;
    }
  }

  /**
   * What the lead record's subtabs show: opportunities raised for this lead,
   * and activities (calls, tasks, events) logged against it in NetSuite.
   * @param {string} displayId e.g. "LEAD/SIB/3567"
   */
  function related(displayId) {
    const lead = resolveLead(displayId);
    if (!lead) throw new Error('Lead ' + displayId + ' was not found, or is no longer a lead.');
    const opportunities = query.runSuiteQL({
      query: `SELECT tranid AS id, NVL(BUILTIN.DF(custbody_itbs_ins_policy_class), '-') AS policyclass,
                NVL(BUILTIN.DF(entitystatus), '-') AS status, NVL(projectedtotal, 0) AS amount
              FROM opportunity WHERE entity = ? AND voided = 'F' ORDER BY trandate DESC`,
      params: [lead.id]
    }).asMappedResults().map(r => ({ id: r.id, policyClass: r.policyclass, status: r.status, amount: Number(r.amount) || 0 }));
    const activities = query.runSuiteQL({
      query: `SELECT * FROM (
                SELECT 'Call' AS atype, title, startdate, BUILTIN.DF(assigned) AS owner, status FROM phonecall WHERE company = ?
                UNION ALL SELECT 'Task', title, startdate, BUILTIN.DF(assigned), status FROM task WHERE company = ?
                UNION ALL SELECT 'Event', title, startdate, BUILTIN.DF(organizer), status FROM calendarevent WHERE company = ?
              ) ORDER BY startdate DESC`,
      params: [lead.id, lead.id, lead.id]
    }).asMappedResults().map(r => ({ date: r.startdate || '-', type: r.atype, owner: r.owner || '-', subject: r.title || '-', status: r.status || '-' }));
    return { opportunities, activities };
  }

  return { listStatuses, updateStatus, formOptions, createLead, related };
});
