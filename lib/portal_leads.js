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

  /** Active customer statuses of one stage (LEAD by default, PROSPECT or CUSTOMER), by name (00-, 01-, ...). */
  function listStatuses(stage) {
    const st = stage === 'PROSPECT' || stage === 'CUSTOMER' ? stage : 'LEAD';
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
    altphone: 'text',                            // "Office Number" on corporate leads (ENH-026)
    custentity_itbs_whatsapp_number: 'text',     // "WhatsApp Number" (ENH-027)
    custentity_itbs_vat_reg_num: 'text',         // "VAT Registration Number"
    vatregnumber: 'text',                        // standard "Tax Reg. Number"
    custentity_itbs_politically_exposed_pe: 'check',
    custentityitbs_ins_cra_completed: 'check',
    custentity_itbs_ins_blacklisted: 'check',
    comments: 'text',
    // Customer form only (SIB Prospect Form fields SIB's customers use).
    custentity_itbs_type_entity: 'list',         // Type of Entity
    custentity_itbs_vat_certificate: 'text',
    custentity_itbs_natutre_of_business: 'text',
    custentity_itbs_place_of_business: 'text',
    custentity_itbs_occupation_type: 'list',
    custentity_itbs_profession: 'text',
    custentity_itbs_name_emloyee_address: 'text',
    custentity_itbs_driving_license_num: 'text',
    custentity4_2: 'date',                       // Date of Issue License
    custentity_itbs_country_of_issue: 'text',
    custentity_itbs_salary_income_employment: 'check',
    custentity_itbs_sib_retirement_pension: 'check',
    custentity_itbs_sib_saving: 'check',
    custentity_itbs_income_from_trading: 'check',
    custentity_itbs_gift_inheritance: 'check',
    custentity_itbs_sale_of_company_shares: 'check',
    custentity_itbs_investment_shareholders: 'check',
    custentity_itbs_comp_dividends: 'check',
    custentity_itbs_rental_properties: 'check',
    custentity_itbs_loan_from_shareholders: 'check',
    custentity_itbs_loan_from_financial_inst: 'check',
    custentity_itbs_sales_of_company: 'check',
    custentity_itbs_others_source_of_refund: 'text',
    custentity11: 'check',                       // Motor Policy
    custentity12: 'check',                       // Household Policy
    custentity13: 'check',                       // Health Policy
    custentity14: 'check',                       // Travel Policy
    // SIB Customer Form Company / Individual (production layout)
    fax: 'text',
    custentity_itbs_selfemployed_brn: 'text',     // BRN No.
    custentity_itbs_cust_transaction_type: 'list', // Transaction Type (mandatory on the customer forms)
    custentity_itbs_other_insurance_info: 'text',
    custentity_itbs_proceeds_from_investment: 'check',
    custentity_itbs_court_award_compensation: 'check',
    custentity_itbs_sib_lottery_casinon: 'check',
    // Politically Exposed Person subtab
    custentity3: 'check',                        // Head of State
    custentity4: 'check',                        // Head of Government
    custentity5: 'check',                        // Senior Politicians
    custentity6: 'check',                        // Senior Government Officials
    custentity7: 'check',                        // Senior Judicial Officials
    custentity8: 'check',                        // Senior Military Officials
    custentity1: 'check',                        // Senior Executives of State-Owned Corporations
    custentity10: 'check',                       // Important Political Party Officials
    custentity_itbs_name_of_pep: 'text',
    custentityitbs_organisation_of_pep: 'text',  // Organisation / Institution
    custentity_itbs_organisation_of_pep: 'check', // Members of Senior Management in an International Organisation
    custentityitbs_nature_of_prominent_: 'text'
  };

  /** SIB's customer forms (Customization > Forms > Entry Forms), one per kind of customer. */
  const CUSTOMER_FORM = { company: 1191, person: 1190 };

  // Company-only and individual-only fields never cross over.
  const COMPANY_ONLY = ['companyname', 'custentity_itbs_brn_number', 'custentity_itbs_certificate_incoorporate', 'altphone',
    'custentity_itbs_type_entity', 'custentity_itbs_vat_certificate', 'custentity_itbs_investment_shareholders', 'custentity_itbs_comp_dividends',
    'custentity_itbs_rental_properties', 'custentity_itbs_loan_from_shareholders', 'custentity_itbs_loan_from_financial_inst', 'custentity_itbs_sales_of_company'];
  const PERSON_ONLY = ['salutation', 'firstname', 'lastname', 'custentity_itbs_passportnumber', 'custentity42_2',
    'custentity_itbs_maiden_name', 'custentity_itbs_ins_occupation', 'custentity_itbs_nationality',
    'custentity_itbs_occupation_type', 'custentity_itbs_profession', 'custentity_itbs_name_emloyee_address',
    'custentity4_2', 'homephone'];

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
      custentity_itbs_ins_occupation: options('occupation', "SELECT id, name FROM customrecord_itbs_ins_occupation WHERE isinactive = 'F' ORDER BY name"),
      custentity_itbs_type_entity: options('typeentity', "SELECT id, name FROM customlist_itbs_type_entity WHERE isinactive = 'F' ORDER BY name"),
      custentity_itbs_occupation_type: options('occupationtype', "SELECT id, name FROM customlist_itbs_occupation_type WHERE isinactive = 'F' ORDER BY id"),
      custentity_itbs_cust_transaction_type: options('transactiontype', "SELECT id, name FROM customrecord_itbs_cust_tran_type WHERE isinactive = 'F' ORDER BY name"),
      compliance: stage === 'CUSTOMER' ? complianceColumns() : null
    };
  }

  /* ------------------------------------------------------------------
     Compliance subtab: the customer's "Compliance Items" lines
     (custom record Compliance Items, a sublist on the customer forms).
     Columns and their lists are read from the form itself.
     ------------------------------------------------------------------ */

  const COMPLIANCE_LABELS = ['Compliance Item', 'Document', 'Document Reference', 'Document Date', 'General Location (2)',
    'Expiry Date (2)', 'Override Date', 'Status'];

  /** The Compliance Items sublist id on this customer record (recmach...), found by its Compliance Item column. */
  function complianceSublist(rec) {
    const subs = (rec.getSublists() || []).filter(id => /^recmach/.test(id));
    for (let i = 0; i < subs.length; i++) {
      let f = [];
      try { f = rec.getSublistFields({ sublistId: subs[i] }) || []; } catch (e) { f = []; }
      if (f.indexOf('custrecord1_3') !== -1) return subs[i];
    }
    return null;
  }

  /** [{id, label, type: 'select'|'date'|'text'|'file', options?}] in NetSuite's column order. */
  function complianceCols(rec, sub) {
    rec.selectNewLine({ sublistId: sub });
    const byLabel = {};
    (rec.getSublistFields({ sublistId: sub }) || []).forEach(fid => {
      let f = null;
      try { f = rec.getCurrentSublistField({ sublistId: sub, fieldId: fid }); } catch (e) { f = null; }
      if (f && f.label && !byLabel[f.label]) byLabel[f.label] = { fid, f };
    });
    const cols = [];
    COMPLIANCE_LABELS.forEach(label => {
      const hit = byLabel[label];
      if (!hit) return;
      const t = String(hit.f.type || '').toLowerCase();
      const col = { id: hit.fid, label: label.replace(/ \(2\)$/, ''), type: label === 'Document' ? 'file' : t === 'date' ? 'date' : t === 'select' ? 'select' : 'text' };
      if (col.type === 'select') {
        try {
          col.options = hit.f.getSelectOptions().filter(o => String(o.value) !== '').map(o => ({ id: String(o.value), name: o.text }));
        } catch (e) { col.options = []; }
      }
      cols.push(col);
    });
    rec.cancelLine({ sublistId: sub });
    return cols;
  }

  /** Columns for a new customer (from the company form; both forms carry the same subtab). */
  function complianceColumns() {
    try {
      const rec = record.create({ type: record.Type.CUSTOMER, isDynamic: true, defaultValues: { customform: CUSTOMER_FORM.company } });
      const sub = complianceSublist(rec);
      return sub ? complianceCols(rec, sub) : null;
    } catch (err) {
      log.error({ title: 'portal_leads.complianceColumns', details: err });
      return null;
    }
  }

  /** The customer's current compliance lines: [{line, values: {fid: value}, texts: {fid: text}}]. */
  function complianceLines(rec, sub, cols) {
    const out = [];
    const n = rec.getLineCount({ sublistId: sub });
    for (let i = 0; i < n; i++) {
      const values = {}, texts = {};
      cols.forEach(c => {
        let v = '', t = '';
        try { v = rec.getSublistValue({ sublistId: sub, fieldId: c.id, line: i }); } catch (e) { v = ''; }
        try { t = rec.getSublistText({ sublistId: sub, fieldId: c.id, line: i }); } catch (e) { t = ''; }
        values[c.id] = c.type === 'date' ? ymd(v) : v === null || v === undefined ? '' : String(v);
        texts[c.id] = t === null || t === undefined ? '' : String(t);
      });
      out.push({ line: i, values, texts });
    }
    return out;
  }

  /**
   * Saves the Compliance subtab: lines with a line number are updated (or
   * removed when remove is set), the others are added. Document is a File
   * Cabinet file id (the portal uploads the file first).
   */
  function saveCompliance(displayId, lines) {
    const id = resolveCustomer(displayId);
    if (!id) throw new Error('Customer ' + displayId + ' was not found.');
    const rec = record.load({ type: record.Type.CUSTOMER, id, isDynamic: true });
    const sub = complianceSublist(rec);
    if (!sub) throw new Error('This customer\'s NetSuite form has no Compliance subtab.');
    const cols = complianceCols(rec, sub);
    const setLine = vals => cols.forEach(c => {
      if (!(c.id in vals)) return;
      const val = clean(vals[c.id]);
      if (c.type === 'date') rec.setCurrentSublistValue({ sublistId: sub, fieldId: c.id, value: val ? toDate(val) : null });
      else if (c.type === 'select' || c.type === 'file') { if (val && !/^\d+$/.test(val)) throw new Error('Invalid ' + c.label + '.'); rec.setCurrentSublistValue({ sublistId: sub, fieldId: c.id, value: val ? Number(val) : '' }); }
      else rec.setCurrentSublistValue({ sublistId: sub, fieldId: c.id, value: val.slice(0, 300) });
    });
    const list = Array.isArray(lines) ? lines : [];
    // Removals last-first, so earlier line numbers stay valid.
    list.filter(l => l.remove && /^\d+$/.test(String(l.line))).map(l => Number(l.line)).sort((a, b) => b - a)
      .forEach(i => rec.removeLine({ sublistId: sub, line: i }));
    const removed = list.filter(l => l.remove).map(l => Number(l.line));
    list.filter(l => !l.remove && /^\d+$/.test(String(l.line))).forEach(l => {
      const i = Number(l.line) - removed.filter(r => r < Number(l.line)).length;
      rec.selectLine({ sublistId: sub, line: i });
      setLine(l.values || {});
      rec.commitLine({ sublistId: sub });
    });
    list.filter(l => !l.remove && !/^\d+$/.test(String(l.line))).forEach(l => {
      const vals = l.values || {};
      if (!cols.some(c => clean(vals[c.id]))) return; // an empty line
      rec.selectNewLine({ sublistId: sub });
      setLine(vals);
      rec.commitLine({ sublistId: sub });
    });
    rec.save({ enableSourcing: true, ignoreMandatoryFields: false });
    log.audit({ title: 'portal_leads.saveCompliance', details: displayId + ': ' + list.length + ' line(s)' });
    return { id: displayId };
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
    const isCustomer = stage === 'CUSTOMER';
    // A customer is saved exactly like a prospect (SIB Prospect Form, its own rules), at the Customer stage.
    const isProspect = stage === 'PROSPECT' || isCustomer;
    const word = isCustomer ? 'customer' : isProspect ? 'prospect' : 'lead';
    const p = payload || {};
    const v = p.values || {};
    const isPerson = p.isPerson === true;

    // Same required fields as the form - checked again here, never trusted.
    // Leads follow the enhancement register: NIC/passport optional (ENH-005),
    // Phone required (ENH-009/024), and a corporate lead needs a contact
    // person and office number (ENH-025/026). Prospects keep their own rules.
    // Customers follow SIB's customer forms: Name of Entity (or first/last
    // name), Status and Transaction Type are mandatory there.
    const need = isCustomer
      ? (isPerson ? [['firstname', 'First name'], ['lastname', 'Last name']] : [['companyname', 'Name of entity']])
          .concat([['entitystatus', 'Status'], ['custentity_itbs_cust_transaction_type', 'Transaction type']])
      : (isPerson
        ? [['firstname', 'First name'], ['lastname', 'Last name']]
            .concat(isProspect ? [['custentity_itbs_customer_nic_passport_id', 'NIC or passport number']] : [])
        : [['companyname', 'Company name'], ['custentity_itbs_brn_number', 'BRN']]
            .concat(isProspect ? [] : [['altphone', 'Office number']]))
          .concat(isProspect ? [] : [['phone', 'Phone']])
          .concat([['category', 'Category'], ['entitystatus', isProspect ? 'Prospect status' : 'Lead status'], ['currency', 'Currency']]);
    need.forEach(([id, label]) => {
      if (!clean(v[id])) throw new Error(label + ' is required.');
    });
    const contactName = clean((p.contact || {}).name).slice(0, 64);
    if (!isProspect && !isPerson && !contactName) throw new Error('Contact person is required.');
    if ((!isProspect || isCustomer) && !clean(p.subsidiary)) p.subsidiary = leadSubsidiaryId();
    if (!/^\d+$/.test(clean(p.subsidiary))) throw new Error('Primary subsidiary is required.');

    // Statuses of this stage only, as with status edits.
    if (!listStatuses(stage).some(s => s.id === clean(v.entitystatus))) throw new Error('That is not an available ' + word + ' status in NetSuite.');

    const rec = record.create({ type: isCustomer ? record.Type.CUSTOMER : isProspect ? record.Type.PROSPECT : record.Type.LEAD, isDynamic: true });
    // The custom form goes first: switching form resets the record's fields.
    if (isCustomer) rec.setValue({ fieldId: 'customform', value: isPerson ? CUSTOMER_FORM.person : CUSTOMER_FORM.company });
    else if (isProspect) rec.setValue({ fieldId: 'customform', value: SIB_PROSPECT_FORM });
    rec.setValue({ fieldId: 'isperson', value: isPerson ? 'T' : 'F' });
    rec.setValue({ fieldId: 'subsidiary', value: Number(p.subsidiary) }); // first: sources currency and other defaults

    applyValues(rec, v, isPerson, false);
    applyAddress(rec, p.address || {});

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
    log.audit({ title: 'portal_leads.createLead', details: (isCustomer ? 'Customer ' : isProspect ? 'Prospect ' : 'Lead ') + row.entityid + ' (' + internalId + ')' });

    // Corporate lead: the contact person becomes a NetSuite contact linked to
    // the lead (ENH-025). Best effort - the lead is already saved.
    let contactSaved = null;
    if (!isProspect && !isPerson && contactName) {
      contactSaved = createContact(internalId, Number(p.subsidiary), contactName, clean(v.altphone));
    }
    return { id: (isCustomer ? 'CUS/SIB/' : isProspect ? 'PRO/SIB/' : 'LEAD/SIB/') + row.entityid, internalId, name: row.name, status: row.status, contactSaved };
  }

  /**
   * The whitelisted fields onto the record. On edit (clearEmpty), an emptied
   * text or list field is cleared; on create, empty fields are left alone.
   */
  function applyValues(rec, v, isPerson, clearEmpty) {
    const skip = isPerson ? COMPANY_ONLY : PERSON_ONLY;
    Object.keys(LEAD_FIELDS).forEach(fieldId => {
      if (skip.indexOf(fieldId) !== -1 || !(fieldId in v)) return;
      const kind = LEAD_FIELDS[fieldId];
      const raw = v[fieldId];
      if (kind === 'check') { rec.setValue({ fieldId, value: raw === true }); return; }
      const val = clean(raw);
      if (!val) {
        if (clearEmpty && fieldId !== 'entitystatus' && fieldId !== 'currency' && fieldId !== 'category') {
          try { rec.setValue({ fieldId, value: kind === 'date' ? null : '' }); } catch (e) { /* field not on this form */ }
        }
        return;
      }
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
  }

  /** The default address - NetSuite keeps it as a subrecord on the addressbook sublist. Edits the first line if there is one. */
  function applyAddress(rec, a) {
    if (!(clean(a.addr1) || clean(a.city))) return;
    let line = -1;
    try {
      const n = rec.getLineCount({ sublistId: 'addressbook' });
      for (let i = 0; i < n && line === -1; i++) {
        if (rec.getSublistValue({ sublistId: 'addressbook', fieldId: 'defaultbilling', line: i })) line = i;
      }
      if (line === -1 && n > 0) line = 0;
    } catch (e) { line = -1; }
    if (line === -1) {
      rec.selectNewLine({ sublistId: 'addressbook' });
      rec.setCurrentSublistValue({ sublistId: 'addressbook', fieldId: 'defaultbilling', value: true });
      rec.setCurrentSublistValue({ sublistId: 'addressbook', fieldId: 'defaultshipping', value: true });
    } else {
      rec.selectLine({ sublistId: 'addressbook', line });
    }
    const addr = rec.getCurrentSublistSubrecord({ sublistId: 'addressbook', fieldId: 'addressbookaddress' });
    const cc = COUNTRY_CODES[clean(a.country)];
    if (cc) addr.setValue({ fieldId: 'country', value: cc }); // country first: it resets the address form
    addr.setValue({ fieldId: 'addr1', value: clean(a.addr1).slice(0, 150) });
    addr.setValue({ fieldId: 'addr2', value: clean(a.addr2).slice(0, 150) });
    addr.setValue({ fieldId: 'city', value: clean(a.city).slice(0, 50) });
    rec.commitLine({ sublistId: 'addressbook' });
  }

  /* ------------------------------------------------------------------
     Customer edit
     ------------------------------------------------------------------ */

  /** "CUS/SIB/3553" -> the active customer's internal id, or null. */
  function resolveCustomer(displayId) {
    const entityId = String(displayId || '').replace(/^CUS\/SIB\//, '');
    if (!entityId) return null;
    const rows = query.runSuiteQL({
      query: "SELECT id FROM customer WHERE entityid = ? AND stage = 'CUSTOMER' AND isinactive = 'F'",
      params: [entityId]
    }).asMappedResults();
    return rows.length ? Number(rows[0].id) : null;
  }

  const ymd = d => d instanceof Date ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : '';

  /** The customer's current values, keyed by field id as the form sends them, and its address. */
  function customerEditData(displayId) {
    const id = resolveCustomer(displayId);
    if (!id) throw new Error('Customer ' + displayId + ' was not found.');
    const rec = record.load({ type: record.Type.CUSTOMER, id });
    const isPerson = rec.getValue({ fieldId: 'isperson' }) === 'T' || rec.getValue({ fieldId: 'isperson' }) === true;
    const values = {};
    Object.keys(LEAD_FIELDS).forEach(fid => {
      let v;
      try { v = rec.getValue({ fieldId: fid }); } catch (e) { return; }
      const kind = LEAD_FIELDS[fid];
      if (kind === 'check') values[fid] = v === true || v === 'T';
      else if (kind === 'date') values[fid] = ymd(v);
      else values[fid] = v === null || v === undefined ? '' : String(v);
    });
    const address = { addr1: '', addr2: '', city: '', country: 'Mauritius' };
    try {
      const n = rec.getLineCount({ sublistId: 'addressbook' });
      let line = 0;
      for (let i = 0; i < n; i++) if (rec.getSublistValue({ sublistId: 'addressbook', fieldId: 'defaultbilling', line: i })) { line = i; break; }
      if (n > 0) {
        const addr = rec.getSublistSubrecord({ sublistId: 'addressbook', fieldId: 'addressbookaddress', line });
        address.addr1 = String(addr.getValue({ fieldId: 'addr1' }) || '');
        address.addr2 = String(addr.getValue({ fieldId: 'addr2' }) || '');
        address.city = String(addr.getValue({ fieldId: 'city' }) || '');
        address.country = addr.getValue({ fieldId: 'country' }) === 'MU' ? 'Mauritius' : 'Other';
      }
    } catch (e) { log.debug('customerEditData address', e.message); }
    let compliance = null;
    try {
      const dyn = record.load({ type: record.Type.CUSTOMER, id, isDynamic: true });
      const sub = complianceSublist(dyn);
      if (sub) { const cols = complianceCols(dyn, sub); compliance = { columns: cols, lines: complianceLines(dyn, sub, cols) }; }
    } catch (e) { log.error({ title: 'customerEditData compliance', details: e }); }
    const options = formOptions('CUSTOMER');
    if (compliance) options.compliance = compliance.columns;
    return { isPerson, values, address, options, compliance: compliance ? compliance.lines : [] };
  }

  /** Saves the Edit form onto the customer. Individual/Company can't be switched here. */
  function updateCustomer(displayId, payload) {
    const id = resolveCustomer(displayId);
    if (!id) throw new Error('Customer ' + displayId + ' was not found.');
    const p = payload || {};
    const v = p.values || {};
    const rec = record.load({ type: record.Type.CUSTOMER, id, isDynamic: true });
    const isPerson = rec.getValue({ fieldId: 'isperson' }) === 'T' || rec.getValue({ fieldId: 'isperson' }) === true;
    const need = isPerson ? [['firstname', 'First name'], ['lastname', 'Last name']] : [['companyname', 'Name of entity']];
    need.concat([['entitystatus', 'Status'], ['custentity_itbs_cust_transaction_type', 'Transaction type']]).forEach(([fid, label]) => {
      if (fid in v && !clean(v[fid])) throw new Error(label + ' is required.');
    });
    if (clean(v.entitystatus) && !listStatuses('CUSTOMER').some(s => s.id === clean(v.entitystatus))) throw new Error('That is not an available customer status in NetSuite.');
    applyValues(rec, v, isPerson, true);
    applyAddress(rec, p.address || {});
    rec.save({ enableSourcing: true, ignoreMandatoryFields: false });
    log.audit({ title: 'portal_leads.updateCustomer', details: displayId + ' (' + id + ')' });
    return { id: displayId, internalId: id };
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

  return { listStatuses, updateStatus, formOptions, createLead, related, customerEditData, updateCustomer, saveCompliance, complianceSublist };
});
