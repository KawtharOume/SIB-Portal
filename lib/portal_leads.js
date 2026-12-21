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
define(['N/query', 'N/record', 'N/log', './portal_phone'], (query, record, log, phone) => {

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
    custentityitbs_nature_of_prominent_: 'text',
    middlename: 'text',
    altemail: 'text'
  };

  /** SIB's customer forms (Customization > Forms > Entry Forms), one per kind of customer. */
  const CUSTOMER_FORM = { company: 1191, person: 1190 };

  // Company-only and individual-only fields never cross over.
  // Individual-only fields never go on a company. (SIB's individual customer
  // form also carries Name of Entity, BRN and the other company fields, so
  // nothing is company-only any more.)
  const COMPANY_ONLY = [];
  const PERSON_ONLY = ['salutation', 'firstname', 'middlename', 'lastname', 'custentity_itbs_passportnumber', 'custentity42_2',
    'custentity_itbs_maiden_name', 'custentity_itbs_ins_occupation', 'custentity_itbs_nationality',
    'custentity_itbs_occupation_type', 'custentity_itbs_profession', 'custentity_itbs_name_emloyee_address',
    'custentity4_2', 'homephone'];

  // Address countries are matched by name or ISO code (lib/portal_phone.js has every country).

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
  /** Custom form "SIB Lead Form" (custform_itbs_sib_lead_form): new leads open on it in NetSuite. */
  const SIB_LEAD_FORM = 1188;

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
      // The lead form's Country list, and each country's phone number rules (lib/portal_phone.js).
      phoneCountries: stage === 'LEAD' || stage === 'PROSPECT' || !stage ? phone.countries() : null,
      // Customers and leads both have the Compliance subtab (SIB customer forms, SIB Lead Form).
      compliance: stage === 'CUSTOMER' || stage === 'PROSPECT' || !stage || stage === 'LEAD' ? complianceColumns() : null
    };
  }

  /* ------------------------------------------------------------------
     Compliance subtab: the customer's Compliance Items records
     (customrecord_itbs_ins_compliance, linked to the customer by
     custrecord7). The dropdowns use NetSuite's own lists.
     ------------------------------------------------------------------ */

  const COMPLIANCE_RECORD = 'customrecord_itbs_ins_compliance';
  const COMPLIANCE_PARENT = 'custrecord7';
  const COMPLIANCE_COLS = [
    { id: 'custrecord1_3', label: 'Compliance Item', type: 'select',
      sql: "SELECT id, name FROM customlist_itbs_ins_compliance_item WHERE isinactive = 'F' ORDER BY name" },
    { id: 'custrecord31', label: 'Document', type: 'file' },
    { id: 'custrecord32', label: 'Document Reference', type: 'text' },
    { id: 'custrecord33', label: 'Document Date', type: 'date' },
    { id: 'custrecord3', label: 'General Location', type: 'select',
      sql: "SELECT id, fullname AS name FROM location WHERE isinactive = 'F' ORDER BY fullname" },
    { id: 'custrecord4', label: 'Expiry Date', type: 'date' },
    { id: 'custrecord5', label: 'Override Date', type: 'date' },
    { id: 'custrecord2', label: 'Status', type: 'select',
      sql: "SELECT id, name FROM customlist_itbs_ins_compliance_status WHERE isinactive = 'F' ORDER BY name" }
  ];

  /** [{id, label, type: 'select'|'date'|'text'|'file', options?}] with each list read from NetSuite. */
  function complianceColumns() {
    return COMPLIANCE_COLS.map(c => {
      const col = { id: c.id, label: c.label, type: c.type };
      if (c.sql) col.options = options('compliance ' + c.label, c.sql);
      return col;
    });
  }

  /** The customer's compliance lines: [{line: record id, values: {fid: value}, texts: {fid: text}}]. */
  function complianceLines(customerId) {
    const sel = COMPLIANCE_COLS.map(c => c.type === 'date'
      ? "TO_CHAR(r." + c.id + ", 'YYYY-MM-DD') AS v_" + c.id
      : 'r.' + c.id + ' AS v_' + c.id + (c.type === 'select' ? ', BUILTIN.DF(r.' + c.id + ') AS t_' + c.id
        : c.type === 'file' ? ', (SELECT f.name FROM file f WHERE f.id = r.' + c.id + ') AS t_' + c.id : '')).join(', ');
    let rows = [];
    try {
      rows = query.runSuiteQL({
        query: 'SELECT r.id, ' + sel + ' FROM ' + COMPLIANCE_RECORD + ' r WHERE r.' + COMPLIANCE_PARENT + " = ? AND r.isinactive = 'F' ORDER BY r.id",
        params: [Number(customerId)]
      }).asMappedResults();
    } catch (err) {
      log.error({ title: 'portal_leads.complianceLines', details: err });
      return [];
    }
    return rows.map(r => {
      const values = {}, texts = {};
      COMPLIANCE_COLS.forEach(c => {
        const v = r['v_' + c.id];
        values[c.id] = v === null || v === undefined ? '' : String(v);
        texts[c.id] = r['t_' + c.id] === null || r['t_' + c.id] === undefined ? values[c.id] : String(r['t_' + c.id]);
        // A document's file name, without the portal's filing prefix ("leads_LEAD-SIB-3576_").
        if (c.type === 'file') texts[c.id] = texts[c.id].replace(/^[a-z]+_[A-Z]+-SIB-[^_]+_/, '');
      });
      return { line: String(r.id), values, texts };
    });
  }

  /**
   * Saves the Compliance subtab: lines with a line (record id) are updated,
   * or deleted when remove is set; the others are created. Document is a
   * File Cabinet file id (the portal uploads the file first).
   */
  function saveCompliance(displayId, lines) {
    const customerId = resolveCustomer(displayId);
    if (!customerId) throw new Error('Customer ' + displayId + ' was not found.');
    return saveComplianceFor(customerId, displayId, lines);
  }

  /** A new lead's Compliance items: the New lead form sends them once NetSuite has created the lead. */
  function saveLeadCompliance(displayId, lines) {
    const lead = resolveLead(displayId);
    if (!lead) throw new Error('Lead ' + displayId + ' was not found, or is no longer a lead.');
    return saveComplianceFor(Number(lead.id), displayId, lines);
  }

  function saveComplianceFor(customerId, displayId, lines) {
    const mine = {};
    complianceLines(customerId).forEach(l => { mine[l.line] = true; });
    const setAll = (rec, vals) => COMPLIANCE_COLS.forEach(c => {
      if (!(c.id in vals)) return;
      const val = clean(vals[c.id]);
      if (c.type === 'date') rec.setValue({ fieldId: c.id, value: val ? toDate(val) : null });
      else if (c.type === 'select' || c.type === 'file') {
        if (val && !/^\d+$/.test(val)) throw new Error('Invalid ' + c.label + '.');
        rec.setValue({ fieldId: c.id, value: val ? Number(val) : '' });
      } else rec.setValue({ fieldId: c.id, value: val.slice(0, 300) });
    });
    let n = 0;
    (Array.isArray(lines) ? lines : []).forEach(l => {
      const lineId = clean(l.line);
      const vals = l.values || {};
      if (lineId) {
        // Only this customer's own compliance records can be changed here.
        if (!mine[lineId]) throw new Error('That compliance item does not belong to ' + displayId + '.');
        if (l.remove) { record.delete({ type: COMPLIANCE_RECORD, id: Number(lineId) }); n++; return; }
        const rec = record.load({ type: COMPLIANCE_RECORD, id: Number(lineId) });
        setAll(rec, vals);
        rec.save({ ignoreMandatoryFields: false });
        n++;
        return;
      }
      if (l.remove || !COMPLIANCE_COLS.some(c => clean(vals[c.id]))) return; // an empty new line
      const rec = record.create({ type: COMPLIANCE_RECORD });
      rec.setValue({ fieldId: COMPLIANCE_PARENT, value: customerId });
      setAll(rec, vals);
      rec.save({ ignoreMandatoryFields: false });
      n++;
    });
    log.audit({ title: 'portal_leads.saveCompliance', details: displayId + ': ' + n + ' compliance item(s) saved' });
    return { id: displayId, saved: n };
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
    // Leads: Phone required (ENH-009/024), a corporate lead needs a contact
    // person and office number (ENH-025/026), and - as on the SIB Lead Form in
    // NetSuite - an individual needs their NIC or passport number and every
    // lead a Transaction Type. Prospects keep their own rules.
    // Customers follow SIB's customer forms: Name of Entity (or first/last
    // name), Status and Transaction Type are mandatory there.
    const need = isCustomer
      ? (isPerson ? [['firstname', 'First name'], ['lastname', 'Last name']] : [['companyname', 'Name of entity']])
          .concat([['entitystatus', 'Status'], ['custentity_itbs_cust_transaction_type', 'Transaction type']])
      : (isPerson
        ? [['firstname', 'First name'], ['lastname', 'Last name'], ['custentity_itbs_customer_nic_passport_id', 'NIC or passport number']]
        : [['companyname', 'Company name'], ['custentity_itbs_brn_number', 'BRN']]
            .concat(isProspect ? [] : [['altphone', 'Office number']]))
          .concat(isProspect ? [['phone', 'Phone'], ['custentity_itbs_cust_transaction_type', 'Transaction type']].concat(isPerson ? [['mobilephone', 'Mobile phone']] : []) : [['phone', 'Phone']])
          .concat(isProspect ? [['entitystatus', 'Prospect status'], ['currency', 'Currency']] : [['category', 'Category'], ['entitystatus', 'Lead status'], ['currency', 'Currency']])
          .concat(isProspect ? [] : [['custentity_itbs_cust_transaction_type', 'Transaction type']]);
    need.forEach(([id, label]) => {
      if (!clean(v[id])) throw new Error(label + ' is required.');
    });
    if (!isProspect) checkLeadPhones(v, isPerson, p.address);
    else if (!isCustomer) checkLeadPhones(v, isPerson, p.address, true);   // a prospect's numbers are Mauritian, whatever its nationality or country
    const contactName = clean((p.contact || {}).name).slice(0, 64);
    if (!isProspect && !isPerson && !contactName) throw new Error('Contact person is required.');
    if ((!isProspect || isCustomer) && !clean(p.subsidiary)) p.subsidiary = leadSubsidiaryId();
    if (!/^\d+$/.test(clean(p.subsidiary))) throw new Error('Primary subsidiary is required.');

    // Statuses of this stage only, as with status edits.
    if (!listStatuses(stage).some(s => s.id === clean(v.entitystatus))) throw new Error('That is not an available ' + word + ' status in NetSuite.');

    const customerForm = isPerson ? CUSTOMER_FORM.person : CUSTOMER_FORM.company;
    let rec;
    let viaProspect = false;
    if (isCustomer) {
      try {
        rec = record.create({ type: record.Type.CUSTOMER, isDynamic: true, defaultValues: { customform: customerForm } });
      } catch (err) {
        // SIB's NetSuite refuses to open a new customer before the Client Risk
        // Assessment is done ("CRA has not yet been completed"). In NetSuite the
        // client is a prospect first and becomes a customer once its CRA is
        // complete - the portal follows that path, and only when the user has
        // confirmed the CRA (CRA Completed ticked). NetSuite still checks the
        // conversion itself.
        if (!/CRA has not yet been completed/i.test(String(err.message || err))) throw err;
        if (v.custentityitbs_ins_cra_completed !== true) {
          throw new Error('NetSuite only creates a customer once the Client Risk Assessment (CRA) is completed. ' +
            'Complete the CRA, tick CRA Completed and save again - or create the client as a prospect for now.');
        }
        viaProspect = true;
        rec = record.create({ type: record.Type.PROSPECT, isDynamic: true, defaultValues: { customform: customerForm } });
      }
    } else {
      rec = record.create({ type: isProspect ? record.Type.PROSPECT : record.Type.LEAD, isDynamic: true,
        defaultValues: { customform: isProspect ? SIB_PROSPECT_FORM : SIB_LEAD_FORM } });
    }
    // The custom form goes first: switching form resets the record's fields.
    // Leads are saved on the SIB Lead Form, so NetSuite opens them on it
    // (WhatsApp Number, Compliance subtab...) rather than the standard form.
    if (isCustomer) rec.setValue({ fieldId: 'customform', value: customerForm });
    else rec.setValue({ fieldId: 'customform', value: isProspect ? SIB_PROSPECT_FORM : SIB_LEAD_FORM });
    rec.setValue({ fieldId: 'isperson', value: isPerson ? 'T' : 'F' });
    rec.setValue({ fieldId: 'subsidiary', value: Number(p.subsidiary) }); // first: sources currency and other defaults

    // Saved as a prospect first: it takes a prospect status until it is converted.
    const customerStatus = clean(v.entitystatus);
    // NetSuite opens a new prospect at "02-In Discussion" (its first prospect status) - never "07-Closed Lost".
    const prospectStatuses = listStatuses('PROSPECT');
    const openStatus = prospectStatuses.filter(x => /in discussion/i.test(x.name))[0] || prospectStatuses.filter(x => !/lost/i.test(x.name))[0] || {};
    const firstValues = viaProspect ? Object.assign({}, v, { entitystatus: openStatus.id || '' }) : v;
    copyBusinessActivity(firstValues);
    applyValues(rec, firstValues, isPerson, false);
    applyAddress(rec, p.address || {});

    // Leads skip NetSuite's own mandatory flags: the default lead form marks
    // Phone/Mobile Phone mandatory, and Transaction Type
    // (custentity_itbs_cust_transaction_type) is mandatory account-wide but
    // set on no existing lead. The portal's required fields are checked
    // above instead. Prospects keep the SIB Prospect Form's own rules.
    const internalId = rec.save({ enableSourcing: true, ignoreMandatoryFields: !isProspect });

    // Prospect -> customer: set the customer status, as when converting in NetSuite.
    let warning = '';
    if (viaProspect) {
      try {
        const cust = record.load({ type: record.Type.CUSTOMER, id: internalId, isDynamic: true });
        cust.setValue({ fieldId: 'entitystatus', value: Number(customerStatus) });
        cust.save({ enableSourcing: true, ignoreMandatoryFields: false });
      } catch (err) {
        log.error({ title: 'portal_leads.createLead convert to customer', details: err });
        warning = 'Saved in NetSuite as a prospect, but NetSuite would not make it a customer yet: ' + (err.message || err);
      }
    }
    const row = query.runSuiteQL({
      query: "SELECT entityid, NVL(altname, entityid) AS name, BUILTIN.DF(entitystatus) AS status, stage FROM customer WHERE id = ?",
      params: [internalId]
    }).asMappedResults()[0] || {};
    log.audit({ title: 'portal_leads.createLead', details: (isCustomer ? 'Customer ' : isProspect ? 'Prospect ' : 'Lead ') + row.entityid + ' (' + internalId + ')' + (viaProspect ? ' via prospect, stage now ' + row.stage : '') });

    // Corporate lead: the contact person becomes a NetSuite contact linked to
    // the lead (ENH-025). Best effort - the lead is already saved.
    let contactSaved = null;
    if (!isProspect && !isPerson && contactName) {
      contactSaved = createContact(internalId, Number(p.subsidiary), contactName, clean(v.altphone));
    }
    const prefix = isCustomer ? (row.stage === 'PROSPECT' ? 'PRO/SIB/' : 'CUS/SIB/') : isProspect ? 'PRO/SIB/' : 'LEAD/SIB/';
    return { id: prefix + row.entityid, internalId, name: row.name, status: row.status, contactSaved, warning, stage: row.stage };
  }

  /**
   * The portal's Business Activity dropdown saves to the list field
   * custentity46, but the SIB Lead Form shows the older free-text field
   * custentity_itbs_bussiness_activity. The chosen activity's name goes into
   * that field too, so it shows on the form (unless a text value was sent),
   * also when the activity is changed on edit. An empty pick leaves the text
   * as it is: leads made in NetSuite have only the text.
   */
  function copyBusinessActivity(v) {
    const id = clean(v.custentity46);
    if (!/^\d+$/.test(id) || 'custentity_itbs_bussiness_activity' in v) return;
    try {
      const row = query.runSuiteQL({
        query: 'SELECT TRIM(name) AS name FROM customlist_itbs_ins_busi_act WHERE id = ?', params: [Number(id)]
      }).asMappedResults()[0];
      if (row && row.name) v.custentity_itbs_bussiness_activity = String(row.name);
    } catch (err) {
      log.error({ title: 'portal_leads.copyBusinessActivity', details: err });
    }
  }

  const PHONE_FIELDS = [['phone', 'Phone'], ['mobilephone', 'Mobile phone'], ['altphone', 'Office number'],
    ['homephone', 'Home phone'], ['custentity_itbs_whatsapp_number', 'WhatsApp number']];

  /** Nationality "Residence" (customlist_itbs_ins_nationality), read by name. */
  function isResident(nationalityId) {
    const id = clean(nationalityId);
    if (!/^\d+$/.test(id)) return false;
    try {
      const row = query.runSuiteQL({ query: 'SELECT name FROM customlist_itbs_ins_nationality WHERE id = ?', params: [Number(id)] })
        .asMappedResults()[0];
      return !!row && /^resid/i.test(String(row.name || ''));
    } catch (e) { return false; }
  }

  /**
   * A lead's phone numbers must belong to its country: a company's address
   * country; an individual's Mauritius when their Nationality is Residence,
   * otherwise their address country. Mauritius when there is none. Each
   * number is saved as +<code><number> (e.g. 57574356 -> +23057574356).
   */
  function checkLeadPhones(v, isPerson, address, mauritiusOnly) {
    const iso = mauritiusOnly ? 'MU' : isPerson && isResident(v.custentity_itbs_nationality) ? 'MU' : (phone.isoFor((address || {}).country) || phone.HOME);
    PHONE_FIELDS.forEach(([fid, label]) => {
      if (!(fid in v) || !clean(v[fid])) return;
      const r = phone.check(v[fid], iso);
      if (!r.ok) throw new Error(label + ': ' + r.error + '.');
      v[fid] = r.value;
    });
  }

  /** The lead's contact person (the first active contact), or null. */
  function leadContact(companyId) {
    try {
      const row = query.runSuiteQL({
        query: "SELECT id, TRIM(NVL(firstname, '') || ' ' || NVL(lastname, '')) AS name, officephone FROM contact WHERE company = ? AND isinactive = 'F' ORDER BY id",
        params: [Number(companyId)]
      }).asMappedResults()[0];
      return row ? { id: Number(row.id), name: String(row.name || ''), phone: String(row.officephone || '') } : null;
    } catch (e) { log.debug('leadContact', e.message); return null; }
  }

  /** Edit: renames the lead's contact person and sets its office number, or adds one. */
  function saveLeadContact(companyId, subsidiary, contact, officePhone) {
    const name = clean((contact || {}).name).slice(0, 64);
    if (!name) return true;
    const had = leadContact(companyId);
    if (!had) return createContact(companyId, subsidiary, name, officePhone);
    try {
      const c = record.load({ type: record.Type.CONTACT, id: had.id, isDynamic: true });
      const parts = name.split(/\s+/);
      c.setValue({ fieldId: 'firstname', value: parts.length > 1 ? parts.slice(0, -1).join(' ') : name });
      c.setValue({ fieldId: 'lastname', value: parts.length > 1 ? parts[parts.length - 1] : '' });
      if (officePhone) c.setValue({ fieldId: 'officephone', value: officePhone.slice(0, 32) });
      c.save({ enableSourcing: true, ignoreMandatoryFields: true });
      return true;
    } catch (err) {
      log.error({ title: 'portal_leads.saveLeadContact failed for lead ' + companyId, details: err });
      return false;
    }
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
    const cc = phone.isoFor(a.country);
    if (cc) addr.setValue({ fieldId: 'country', value: cc }); // country first: it resets the address form
    addr.setValue({ fieldId: 'addr1', value: clean(a.addr1).slice(0, 150) });
    addr.setValue({ fieldId: 'addr2', value: clean(a.addr2).slice(0, 150) });
    addr.setValue({ fieldId: 'city', value: clean(a.city).slice(0, 50) });
    rec.commitLine({ sublistId: 'addressbook' });
  }

  /* ------------------------------------------------------------------
     Customer edit
     ------------------------------------------------------------------ */

  /** "CUS/SIB/3553" (customer), "PRO/SIB/758" (prospect) or "LEAD/SIB/3576" (lead) -> the active record's internal id, or null. */
  const stageOf = displayId => {
    const s = String(displayId || '');
    return /^PRO\//.test(s) ? 'PROSPECT' : /^LEAD\//.test(s) ? 'LEAD' : 'CUSTOMER';
  };
  const WORD = { PROSPECT: 'Prospect ', LEAD: 'Lead ', CUSTOMER: 'Customer ' };
  function resolveCustomer(displayId) {
    const entityId = String(displayId || '').replace(/^(CUS|PRO|LEAD)\/SIB\//, '');
    if (!entityId) return null;
    const rows = query.runSuiteQL({
      query: "SELECT id FROM customer WHERE entityid = ? AND stage = ? AND isinactive = 'F'",
      params: [entityId, stageOf(displayId)]
    }).asMappedResults();
    return rows.length ? Number(rows[0].id) : null;
  }

  const ymd = d => d instanceof Date ? d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) : '';

  /** The customer's current values, keyed by field id as the form sends them, and its address. */
  function customerEditData(displayId) {
    const id = resolveCustomer(displayId);
    const stage = stageOf(displayId);
    if (!id) throw new Error(WORD[stage] + displayId + ' was not found.');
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
        address.country = phone.nameFor(addr.getValue({ fieldId: 'country' })) || 'Other';
      }
    } catch (e) { log.debug('customerEditData address', e.message); }
    return { isPerson, values, address, options: formOptions(stage),
      compliance: stage === 'CUSTOMER' || stage === 'PROSPECT' || stage === 'LEAD' ? complianceLines(id) : [],
      contact: stage === 'LEAD' ? leadContact(id) : null };
  }

  /** Saves the Edit form onto the customer. Individual/Company can't be switched here. */
  function updateCustomer(displayId, payload) {
    const id = resolveCustomer(displayId);
    const stage = stageOf(displayId);
    if (!id) throw new Error(WORD[stage] + displayId + ' was not found.');
    const p = payload || {};
    const v = p.values || {};
    const rec = record.load({ type: record.Type.CUSTOMER, id, isDynamic: true });
    const isPerson = rec.getValue({ fieldId: 'isperson' }) === 'T' || rec.getValue({ fieldId: 'isperson' }) === true;
    const isLead = stage === 'LEAD';
    // A lead keeps the New lead form's rules (see createLead).
    const need = isLead
      ? (isPerson
        ? [['firstname', 'First name'], ['lastname', 'Last name'], ['custentity_itbs_customer_nic_passport_id', 'NIC or passport number']]
        : [['companyname', 'Company name'], ['custentity_itbs_brn_number', 'BRN'], ['altphone', 'Office number']])
          .concat([['phone', 'Phone'], ['category', 'Category'], ['entitystatus', 'Lead status'], ['currency', 'Currency'],
            ['custentity_itbs_cust_transaction_type', 'Transaction type']])
      : (isPerson ? [['firstname', 'First name'], ['lastname', 'Last name']] : [['companyname', 'Name of entity']])
          .concat(stage === 'CUSTOMER' ? [['entitystatus', 'Status'], ['custentity_itbs_cust_transaction_type', 'Transaction type']] : [['entitystatus', 'Status']]);
    need.forEach(([fid, label]) => {
      if (fid in v && !clean(v[fid])) throw new Error(label + ' is required.');
    });
    if (isLead && !isPerson && p.contact && !clean(p.contact.name)) throw new Error('Contact person is required.');
    if (clean(v.entitystatus) && !listStatuses(stage).some(s => s.id === clean(v.entitystatus))) throw new Error('That is not an available ' + stage.toLowerCase() + ' status in NetSuite.');
    if (isLead) { checkLeadPhones(v, isPerson, p.address); copyBusinessActivity(v); }
    applyValues(rec, v, isPerson, true);
    applyAddress(rec, p.address || {});
    // Leads skip NetSuite's own mandatory flags, as when they are created (see createLead).
    rec.save({ enableSourcing: true, ignoreMandatoryFields: isLead });
    let contactSaved = null;
    if (isLead && !isPerson && p.contact) contactSaved = saveLeadContact(id, Number(rec.getValue({ fieldId: 'subsidiary' })), p.contact, clean(v.altphone));
    log.audit({ title: 'portal_leads.updateCustomer', details: displayId + ' (' + id + ')' });
    return { id: displayId, internalId: id, contactSaved };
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

  return { listStatuses, updateStatus, formOptions, createLead, related, customerEditData, updateCustomer, saveCompliance, saveLeadCompliance, complianceLines, COMPLIANCE_COLS };
});
