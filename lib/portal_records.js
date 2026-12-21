/**
 * One record's full detail for the portal's record page (A4): header
 * fields, line items, related records, summary totals - all read from the
 * NetSuite record itself, nothing made up. Field labels come from NetSuite
 * (record.getField().label), so they match what staff see in NetSuite.
 *
 * Shape returned to portal.html:
 *   { groups: [{title, fields: [{label, value, kind?, link?: {type, id}}]}],
 *     summary: [[label, value, weight]], subs: [{title, cols, rows, links?}],
 *     nsUrl }
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/record', 'N/query', 'N/url', 'N/log', './portal_validation', './portal_covers'], (record, query, url, log, valid, portalCovers) => {

  const NS_TYPE = {
    leads: 'lead', prospects: 'prospect', customers: 'customer', opportunities: 'opportunity',
    specs: 'customsale_itbs_ins_specif_slip', quotations: 'estimate',
    cra: 'customrecord_itbs_ins_risk_assessment', placing: 'purchaseorder', bills: 'vendorbill',
    policies: 'customsale_itbs_ins_sales_policy', invoices: 'invoice', payments: 'customerpayment',
    endorsements: 'customrecord_itbs_ins_endorsement', claims: 'customrecord_itbs_claim_form_motor'
  };
  const ENTITY = ['leads', 'prospects', 'customers'];

  // Customer page: individuals and companies carry different fields on the
  // SIB Prospect Form (checked against what SIB's customers have filled in).
  const POLICIES_HELD = ['custentity11', 'custentity12', 'custentity13', 'custentity14'];
  const COMPLIANCE = ['custentity_itbs_politically_exposed_pe', 'custentityitbs_ins_cra_completed', 'custentity_itbs_ins_blacklisted', 'comments'];
  const PEP = ['custentity_itbs_politically_exposed_pe', 'custentity4', 'custentity5', 'custentity6', 'custentity7', 'custentity8', 'custentity1',
    'custentity10', 'custentity_itbs_name_of_pep', 'custentityitbs_organisation_of_pep', 'custentity_itbs_organisation_of_pep',
    'custentityitbs_nature_of_prominent_', 'custentity3'];
  const SOURCE_OF_FUNDS = ['custentity_itbs_income_from_trading', 'custentity_itbs_proceeds_from_investment', 'custentity_itbs_investment_shareholders',
    'custentity_itbs_loan_from_financial_inst', 'custentity_itbs_loan_from_shareholders', 'custentity_itbs_court_award_compensation',
    'custentity_itbs_sale_of_company_shares', 'custentity_itbs_rental_properties', 'custentity_itbs_sales_of_company',
    'custentity_itbs_salary_income_employment', 'custentity_itbs_gift_inheritance', 'custentity_itbs_sib_saving',
    'custentity_itbs_sib_retirement_pension', 'custentity_itbs_sib_lottery_casinon'];
  // As on SIB Customer Form Company / Individual (production). On those
  // forms Date of Birth is labelled Date of Incorporation and Country of
  // Issue is labelled Country of Registration - labels come from the form.
  const CUSTOMER_TABS = [
    ['Politically Exposed Person', PEP],
    ['Insurance Information', ['custentity_itbs_other_insurance_info'].concat(POLICIES_HELD)],
    ['Source of Funds And Wealth', SOURCE_OF_FUNDS]
  ];
  const CLASSIFICATION = ['Classification | Occupation Details', ['subsidiary', 'salesrep', 'custentity_itbs_driving_license_num', 'custentity_itbs_selfemployed_brn',
    'custentityitbs_ins_cra_completed', 'custentity_itbs_cust_transaction_type', 'custentity_date_lsa']];
  const COMPANY_FIELDS = ['entitystatus', 'category', 'custentity_itbs_dob', 'custentity_itbs_customer_nic_passport_id',
    'custentity_itbs_brn_number', 'custentity_itbs_certificate_incoorporate', 'custentity_itbs_country_of_issue', 'custentity_itbs_type_entity',
    'custentity_itbs_bussiness_activity', 'vatregnumber'];
  const CUSTOMER_GROUPS = {
    person: [
      ['Primary Information', ['entityid', 'salutation', 'firstname', 'middlename', 'lastname', 'companyname'].concat(COMPANY_FIELDS)],
      ['Email | Phone | Address', ['email', 'altemail', 'phone', 'altphone', 'mobilephone', 'homephone', 'fax', 'defaultaddress']],
      CLASSIFICATION
    ].concat(CUSTOMER_TABS),
    company: [
      ['Primary Information', ['entityid', 'companyname'].concat(COMPANY_FIELDS)],
      ['Email | Phone | Address', ['email', 'phone', 'altphone', 'fax', 'defaultaddress']],
      CLASSIFICATION
    ].concat(CUSTOMER_TABS)
  };

  // A prospect page is laid out like NetSuite's SIB Prospect Form: three sections, then the subtabs
  // (the Compliance subtab is added from the record's Compliance Items).
  const PROSPECT_PERSON = ['entityid', 'salutation', 'firstname', 'lastname', 'category', 'custentity42_2', 'custentity_itbs_maiden_name', 'custentity_itbs_dob',
    'custentity_itbs_customer_nic_passport_id', 'salesrep', 'partner', 'entitystatus', 'custentity_itbs_ins_occupation', 'custentity_itbs_bussiness_activity',
    'custentity_itbs_nationality', 'custentity_itbs_ins_blacklisted', 'custentity_itbs_driving_license_num', 'custentity4_2'];
  const PROSPECT_COMPANY = ['entityid', 'companyname', 'category', 'salesrep', 'partner', 'entitystatus', 'custentity_itbs_ins_occupation', 'custentity_itbs_bussiness_activity',
    'custentity_itbs_brn_number', 'custentity_itbs_certificate_incoorporate', 'custentity_itbs_vat_certificate', 'vatregnumber', 'custentity_itbs_nationality',
    'custentity_itbs_ins_blacklisted', 'custentity_itbs_driving_license_num', 'custentity4_2'];
  const PROSPECT_REST = [
    ['Classification', ['comments', 'subsidiary', 'custentityitbs_ins_cra_completed', 'custentity_itbs_cust_transaction_type', 'custentity_itbs_occupation_type',
      'custentity_itbs_place_of_business', 'custentity_itbs_natutre_of_business', 'custentity_itbs_selfemployed_brn', 'custentity_itbs_profession',
      'custentity_itbs_name_emloyee_address']]
  ];
  const PROSPECT_TAB_TITLES = CUSTOMER_TABS.map(t => t[0]);

  const CUSTOM = ['cra', 'endorsements', 'claims'];

  // Header layout per type: [group title, [field ids]]. Fields missing from
  // the record's form are skipped.
  const GROUPS = {
    leads: [['Primary information', ['entityid', 'companyname', 'firstname', 'lastname', 'entitystatus', 'category', 'salesrep', 'datecreated']],
      ['Contact', ['email', 'phone', 'mobilephone', 'defaultaddress']],
      ['Identification', ['custentity_itbs_customer_nic_passport_id', 'custentity_itbs_brn_number', 'custentity_itbs_nationality', 'custentity_itbs_ins_occupation']]],
    prospects: [['Primary information', ['entityid', 'companyname', 'firstname', 'lastname', 'entitystatus', 'category', 'salesrep', 'datecreated']],
      ['Contact', ['email', 'phone', 'mobilephone', 'defaultaddress']],
      ['Identification & CIF', ['custentity_itbs_customer_nic_passport_id', 'custentity_itbs_brn_number', 'custentity_itbs_nationality', 'custentity_itbs_ins_occupation', 'custentityitbs_ins_cra_completed']]],
    opportunities: [['Primary information', ['tranid', 'entity', 'title', 'entitystatus', 'custbody_itbs_ins_type_motor_non_motor', 'custbody_itbs_ins_policy_class', 'salesrep', 'trandate']],
      ['Sales information', ['projectedtotal', 'probability', 'expectedclosedate', 'department', 'location']]],
    // Same sections and order as NetSuite's Specification Slip form.
    specs: [['Primary information', ['custbody_itbs_ins_type_motor_non_motor', 'custbody_itbs_ins_fleet', 'tranid', 'entity', 'class', 'custbody_itbs_ins_policy_class',
        'custbody_itbs_ins_pls_opportunity', 'custbody_itbs_ins_pls_insurer', 'transtatus', 'trandate', 'startdate', 'enddate', 'postingperiod', 'memo',
        'custbody_itbs_insurance_type', 'custbody_itbs_ins_expiry_insurer', 'custbody_itbs_ins_financial_institutio']],
      ['Placing details', ['custbody_itbs_ins_opportunity_vehicle', 'custbody_itbs_ins_pls_rto_num', 'custbody_itbs_ins_pls_insurance_plan_c', 'custbody_itbs_ins_pls_premium',
        'custbody_itbs_ins_pls_sum_insured', 'custbody_itbs_ins_pls_brokerage_comm', 'custbody_itbs_ins_pls_claim_history', 'custbody_itbs_ins_pls_fleet_rate', 'custbody_itbs_ins_pls_fleet_min_rate']],
      ['Sales information', ['salesrep', 'partner', 'subsidiary', 'department', 'location']],
      ['Driver details', ['custbody_itbs_sib_name_driver', 'custbody_itbs_driver_name', 'custbody_itbs_sib_occupation_driver', 'custbody_itbs_sib_dob_driver',
        'custbody_itbs_sib_license_driver', 'custbody_itbs_driver_id_number', 'custbody_itbs_sib_doi_license']]],
    // A Non-Motor slip: NetSuite's "SIB Specification Slip - Non-Motor" form.
    specsNonMotor: [['Primary information', ['custbody_itbs_ins_type_motor_non_motor', 'tranid', 'entity', 'class', 'custbody_itbs_ins_policy_class',
        'custbody_itbs_ins_pls_opportunity', 'custbody_itbs_ins_pls_insurer', 'transtatus', 'trandate', 'startdate', 'enddate', 'postingperiod', 'otherrefnum', 'memo',
        'custbody_itbs_ins_zone', 'custbody_itbs_ins_situation_to_be_insu', 'custbody_itbs_insurance_type', 'custbody_itbs_ins_financial_institutio']],
      ['Placing details', ['custbody_itbs_ins_pls_premium', 'custbody_itbs_ins_pls_sum_insured', 'custbody_itbs_ins_pls_brokerage_comm']],
      ['Sales information', ['salesrep', 'partner', 'subsidiary', 'department', 'location']],
      ['Perils insured', ['custbody_itbs_ins_peril_insured']],
      ['Construction type & surroundings', ['custbody_itbs_ins_use_of_premises', 'custbody_itbs_ins_mixed_construction', 'custbody_itbs_ins_year_of_construction', 'custbody_itbs_ins_others']],
      ['Security measures', ['custbody_itbs_ins_security_measures']]],
    quotations: [['Primary information', ['tranid', 'entity', 'trandate', 'entitystatus', 'custbody_itbs_ins_type_motor_non_motor', 'custbody_itbs_ins_policy_class', 'opportunity', 'custbody_itbs_ins_specification_slip', 'custbody_itbs_placing_orde_ref', 'custbody_itbs_vendor_bill_ref']],
      ['Sales information', ['duedate', 'probability', 'salesrep', 'leadsource', 'department', 'location', 'memo']]],
    // NetSuite's Risk Assessment form: three columns (ID..Risk Profile | Total Score..Next Approver | Reject Reason..Inactive).
    cra: [['Primary Information', ['name', 'custrecord_itbs_ins_risk_assmt_customer', 'custrecord_itbs_ins_risk_assmt_cust_type', 'custrecord_itbs_ins_risk_assmt_revw_type',
      'custrecord_itbs_ins_risk_assmt_date', 'custrecord_itbs_ins_risk_assmnt_profile',
      'custrecord_itbs_risk_assess_totat_score', 'custrecord_itbs_risk_assess_risk_level', 'custrecord_itbs_risk_assess_intvl_review',
      'custrecord_itbs_ins_approval_status_risk', 'custrecord_itbs_ins_next_app_risk_ass',
      'custrecord_itbs_ins_reject_reason', 'custrecord_itbs_ins_risk_assessor_note', 'isinactive'], [6, 11]]],
    placing: [['Primary information', ['tranid', 'custbody_itbs_ins_customer_insured', 'entity', 'trandate', 'custbody_itbs_ins_type_motor_non_motor', 'custbody_itbs_insurance_type', 'custbody_itbs_ins_pls_insurance_plan_c', 'custbody_itbs_vehicle_po', 'custbody_itbs_sib_reference_quote']],
      ['Approval', ['status', 'approvalstatus', 'nextapprover', 'employee']],
      ['Classification', ['department', 'class', 'location', 'memo']]],
    bills: [['Primary information', ['tranid', 'entity', 'custbody_itbs_ins_customer_insured', 'trandate', 'duedate', 'status', 'createdfrom', 'memo']]],
    // An opened policy shows every section and field of its NetSuite form, empty ones too (a field the form does not carry is left off).
    policies: [['Primary Information', ['tranid', 'custbody_itbs_ins_business_type', 'transtatus', 'trandate', 'class', 'custbody_itbs_ins_policy_type', 'memo', 'otherrefnum']],
      ['Customer', ['entity', 'custbody_itbs_sib_quotation_ref', 'custbody_itbs_ins_pls_opportunity', 'opportunity', 'custbody_itbs_ins_insured_diif_client']],
      ['Vehicle', ['custbody_itbs_ins_opportunity_vehicle', 'custbody_itbs_ins_pls_rto_num', 'custbody_itbs_ins_fleet', 'custbody_itbs_ins_fleet_reference']],
      ['Insurer', ['custbody_itbs_ins_pls_insurer', 'custbody_itbs_ins_pls_insurance_plan_c', 'custbody_itbs_ins_policy_class']],
      ['Policy Details', ['custbody_itbs_policy_num', 'custbody_itbs_ins_cover_note', 'custbody_itbs_ins_insurance_client_ref', 'custbody_itbs_ins_placing_order_po',
        'startdate', 'enddate', 'custbody_itbs_ins_insured_value', 'custbody_itbs_ins_pls_sum_insured', 'custbody_itbs_ins_pls_premium', 'custbody_itbs_ins_pls_excess',
        'custbody_itbs_ins_pls_brokerage_comm', 'custbody_itbs_ins_third_party_limit', 'custbody_itbs_ins_premium_pay_type', 'custbody_itbs_ins_renew_flag',
        'custbody_itbs_ins_plan_add_ons', 'custbody_itbs_abc_renewal_check', 'custbody_itbs_ins_cancel_policy', 'custbody_itbs_ins_cancel_date',
        'custbody_itbs_specification_slip_ref']],
      ['Sales Information', ['salesrep', 'partner']],
      ['Classification', ['subsidiary', 'department', 'location']]],
    policiesNonMotor: [['Primary Information', ['tranid', 'custbody_itbs_ins_business_type', 'entity', 'custbody_itbs_sib_quotation_ref', 'transtatus', 'trandate', 'postingperiod',
        'startdate', 'enddate', 'duedate', 'custbody_itbs_insurance_type', 'memo', 'otherrefnum', 'custbody_itbs_ins_cancel_policy', 'custbody_itbs_ins_cancel_date']],
      ['Sales Information', ['salesrep', 'custbody_itbs_ins_pls_opportunity', 'opportunity', 'partner']],
      ['Classification', ['subsidiary', 'class', 'location', 'department']]],
    invoices: [['Primary information', ['tranid', 'entity', 'trandate', 'duedate', 'status', 'createdfrom', 'memo']],
      ['MRA e-invoicing', ['custbody_itbs_invoice_status_mra', 'custbody_itbs_payload_process_err']]],
    payments: [['Primary information', ['tranid', 'customer', 'trandate', 'status', 'paymentmethod', 'memo', 'payment']]],
    endorsements: [['Primary information', ['name', 'custrecord_itbs_ins_policy_no', 'custrecord_itbs_ins_client_name', 'custrecord_itbs_endorsement_type', 'custrecord_itbs_endorsement_status', 'custrecord_itbs_ins_issue_date', 'custrecord_itbs_ins_diff_sum_insured']]],
    claims: [['Primary information', ['name', 'custrecord_itbs_policy_number', 'custrecord_itbs_name_of_insured', 'custrecord_itbs_type', 'custrecord268', 'custrecord_itbs_occurance_date', 'custrecord_itbs_ins_claim_amount_payable']],
      ['Occurrence', ['custrecord_itbs_etails_of_occurance']]]
  };

  // A claim shows every section and field of NetSuite's claim form (Motor or Non-Motor), empty ones too.
  const CLAIM_LAYOUT = {
    motor: [
      ['Policy', ['custrecord_itbs_type', 'custrecord_itbs_ins_fleet_claim', 'custrecord_itbs_ins_ref_num', 'custrecord_itbs_policy_number', 'custrecord_itbs_period_of_insurance_from',
        'custrecord_itbs_period_of_insurance_to', 'custrecord_itbs_terms_of_insurance', 'custrecord268', 'custrecord_itbs_ins_plan_claim', 'custrecord_itbs_ins_insurer_claim']],
      ['Insured', ['custrecord_itbs_name_of_insured', 'custrecord_itbs_address', 'custrecord_itbs_telephone_number', 'custrecord_itbs_officice_num', 'custrecord_itbs_home_number',
        'custrecord_itbs_email', 'custrecord_itbs_business_reg_num']],
      ['Vehicle', ['custrecord_itbs_vehicle', 'custrecord_itbs_isnured_value', 'custrecord_itbs_registration_num', 'custrecord_itbs_year_make', 'custrecord_itbs_make',
        'custrecord_itbs_model', 'custrecord_itbs_type_of_body']],
      ['Driver', ['custrecord_itbs_driver_name', 'custrecord_itbs_driver_address', 'custrecord_itbs_date_of_birth', 'custrecord_itbs_driving_exp_yrs', 'custrecord_driving_exp_months',
        'custrecord_itbs_driving_license_number', 'custrecord_itbs_ins_driver_telephone_no']],
      ['Particulars of accident', ['custrecord_itbs_was_an_agreed_statment', 'custrecord_itbs_are_you_at_fault', 'custrecord262']],
      ['Damage of insured vehicle', ['custrecord_itbs_vehicle_has_damaged', 'custrecord_itbs_estimate_repairs']],
      ['Details of third party', ['custrecord_itbs_yhird_party_involved', 'custrecord_itbs_third_party_name', 'custrecord_itbs_third_party_address', 'custrecord_itbs_third_party_telephone_nu',
        'custrecord_itbs_third_party_telephone', 'custrecord_itbs_insurer_customer', 'custrecord_itbs_veh_reg_number', 'custrecord_itbs_third_make_model', 'custrecord263']],
      ['The occurrence', ['custrecord_itbs_occurance_date', 'custrecord_itbs_occurance_place', 'custrecord_itbs_etails_of_occurance']],
      ['Vehicle repair details', ['custrecord_itbs_claim_ref_number', 'custrecord_itbs_ins_liability', 'custrecord_itbs_ins_surveyor_date', 'custrecord_itbs_ins_surveyor_name',
        'custrecord_itbs_ins_surveyor_report_date', 'custrecord_itbs_ins_date_of_authorisatio', 'custrecord_itbs_ins_no_days_app_repairs', 'custrecord_itbs_ins_start_date_repairs',
        'custrecord_itbs_ins_cash_offer_amt', 'custrecord_itbs_ins_cash_offer_date_rec']],
      ['Vehicle total loss details', ['custrecord_itbs_ins_date_declared_total', 'custrecord_itbs_ins_total_lost_offer', 'custrecord_itbs_ins_cash_lost_offer']],
      ['Replacement vehicle details', ['custrecord_itbs_ins_loss_of_use_amt_pay', 'custrecord_itbs_ins_date_loss_use_paymen', 'custrecord_itbs_ins_no_days_replacement',
        'custrecord_itbs_ins_date_replacement_veh']],
      ['Recovery details', ['custrecord_itbs_ins_excess_amount', 'custrecord_itbs_ins_date_refunded', 'custrecord_itbs_ins_loss_use_amount', 'custrecord_itbs_ins_recove_date_refunded',
        'custrecord_itbs_ins_cost_repairs_loss', 'custrecord_itbs_ins_date_refunded_cost_r', 'custrecord_itbs_ins_date_claim_settled']]
    ],
    nonMotor: [
      ['Insured', ['custrecord_itbs_type', 'custrecord_itbs_name_of_insured', 'custrecord268', 'custrecord_itbs_ins_ref_num', 'custrecord_itbs_address', 'custrecord_itbs_telephone_number',
        'custrecord_itbs_officice_num', 'custrecord_itbs_home_number', 'custrecord_itbs_email']],
      ['The occurrence', ['custrecord_itbs_occurance_date', 'custrecord_itbs_occurance_place', 'custrecord_itbs_etails_of_occurance']],
      ['The loss', ['custrecord_itbs_details_of_damage', 'custrecord_itbs_estimate_loss_damage', 'custrecord264', 'custrecord_itbs_ins_claim_amount_payable',
        'custrecord_itbs_ins_ex_gratia_payment', 'custrecord_itbs_ins_ex_gratia_reason', 'custrecord_itbs_ins_date_claim_settled']],
      ['Miscellaneous', ['custrecord_itbs_police_been_notified', 'custrecord_itbs_address_of_police_statio', 'custrecord_itbs_ins_surveyor_date', 'custrecord_itbs_ins_surveyor_name',
        'custrecord_itbs_ins_surveyor_report_date']]
    ]
  };

  // Header fields that point at another portal record.
  const LINKS = {
    custbody_itbs_ins_pls_opportunity: 'opportunities', opportunity: 'opportunities',
    custbody_itbs_ins_specification_slip: 'specs', custbody_itbs_specification_slip_ref: 'specs',
    custbody_itbs_placing_orde_ref: 'placing', custbody_itbs_ins_placing_order_po: 'placing', custbody_itbs_vendor_bill_ref: 'bills', createdfrom: null,
    custbody_itbs_sib_reference_quote: 'quotations', custbody_itbs_sib_quotation_ref: 'quotations',
    custrecord_itbs_ins_policy_no: 'policies', custrecord_itbs_policy_number: 'policies'
  };

  // Totals for the Summary card.
  const SUMMARY = {
    opportunities: [['projectedtotal', 'Projected total', '600']],
    specs: [['custbody_itbs_ins_pls_sum_insured', 'Sum insured', '400'], ['custbody_itbs_ins_pls_premium', 'Premium', '600'], ['total', 'Total', '800']],
    quotations: [['subtotal', 'Subtotal', '600'], ['discounttotal', 'Discount', '400'], ['taxtotal', 'Tax total', '400'], ['total', 'Total', '800']],
    placing: [['total', 'Premium to insurer', '800']],
    bills: [['usertotal', 'Bill total', '600'], ['total', 'Total', '800']],
    policies: [['total', 'Gross premium', '800']],
    invoices: [['subtotal', 'Subtotal', '400'], ['taxtotal', 'Tax total', '400'], ['total', 'Total', '600'], ['amountremaining', 'Balance due', '800']],
    payments: [['payment', 'Amount', '800'], ['applied', 'Applied', '400'], ['unapplied', 'Unapplied', '400']],
    claims: [['custrecord_itbs_ins_claim_amount_payable', 'Amount payable', '800']],
    endorsements: [['custrecord_itbs_ins_diff_sum_insured', 'Difference in sum insured', '800']]
  };

  // Which portal list a transaction number belongs to, by its prefix.
  const PREFIX = [[/^OPP\//, 'opportunities'], [/^SPS\//, 'specs'], [/^EST\//, 'quotations'], [/^PO\//, 'placing'],
    [/^POLICY\//, 'policies'], [/^POL\//, 'policies'], [/^INV\//, 'invoices'], [/^PMT\//, 'payments'],
    [/^END\//, 'endorsements'], [/^CLM\//, 'claims']];
  function typeOf(no) {
    for (let i = 0; i < PREFIX.length; i++) if (PREFIX[i][0].test(String(no || ''))) return PREFIX[i][1];
    return null;
  }
  // "Opportunity #OPP/SIB/4771" -> "OPP/SIB/4771"
  const docNo = t => String(t || '').replace(/^.*#/, '').trim();

  const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();

  function fieldOut(rec, fid) {
    let f;
    try { f = rec.getField({ fieldId: fid }); } catch (e) { f = null; }
    if (!f) return null;
    // Some standard fields come back with no label (e.g. lastname on a person's lead form).
    const label = f.label || { firstname: 'First Name', lastname: 'Last Name', middlename: 'Middle Name', companyname: 'Company Name' }[fid] || fid;
    let value, kind = 'text';
    try {
      if (f.type === 'checkbox') value = rec.getValue({ fieldId: fid }) ? 'Yes' : 'No';
      else if (f.type === 'currency') { value = rec.getValue({ fieldId: fid }); kind = 'money'; }
      else if (f.type === 'percent') { const p = rec.getValue({ fieldId: fid }); value = p === '' || p === null ? '' : p + '%'; }
      else {
        value = rec.getText({ fieldId: fid });
        if (Array.isArray(value)) value = value.join(', ');
        if (value === undefined || value === null || value === '') value = rec.getValue({ fieldId: fid });
      }
    } catch (e) {
      value = '';
    }
    const out = { label, value: value === null || value === undefined ? '' : value, kind, fid };
    if (fid in LINKS && value) {
      const no = docNo(value);
      const t = LINKS[fid] || typeOf(no);
      if (t) { out.link = { type: t, id: no }; out.value = no; }
    } else if (fid === 'createdfrom' && value) {
      const no = docNo(value), t = typeOf(no);
      out.value = no;
      if (t) out.link = { type: t, id: no };
    }
    return out;
  }

  function linesOut(rec, sublistId, fids, title, opts) {
    let n = 0;
    try { n = rec.getLineCount({ sublistId }); } catch (e) { return null; }
    if (n < 1) return { title, cols: [], rows: [], empty: 'No lines.' };
    const cols = [], use = [];
    fids.forEach(fid => {
      let f = null;
      try { f = rec.getSublistField({ sublistId, fieldId: fid, line: 0 }); } catch (e) { f = null; }
      if (f) { cols.push(f.label || fid); use.push({ fid, type: f.type }); }
    });
    const rows = [];
    for (let i = 0; i < n; i++) {
      rows.push(use.map(u => {
        try {
          if (opts && opts.plainQty && u.fid === 'quantity') { const q = rec.getSublistValue({ sublistId, fieldId: u.fid, line: i }); return q === '' || q === null ? '' : String(Math.abs(Number(q))); }
          if (u.type === 'currency' || u.type === 'float') { const v = rec.getSublistValue({ sublistId, fieldId: u.fid, line: i }); return v === '' || v === null ? '' : { money: Number(v) }; }
          if (u.type === 'checkbox') return rec.getSublistValue({ sublistId, fieldId: u.fid, line: i }) ? 'Yes' : 'No';
          const t = rec.getSublistText({ sublistId, fieldId: u.fid, line: i });
          if (u.fid === 'price' && String(rec.getSublistValue({ sublistId, fieldId: 'price', line: i })) === '-1') return 'Custom';   // NetSuite's Custom price level
          return t === undefined || t === null || t === '' ? String(rec.getSublistValue({ sublistId, fieldId: u.fid, line: i }) || '') : String(t);
        } catch (e) { return ''; }
      }));
    }
    return { title, cols, rows };
  }

  /* ---------------- Related records (SuiteQL) ---------------- */

  function relTran(title, sql, params, type, cols, map) {
    try {
      const rows = run(sql, params);
      return { title: title + (rows.length ? ' (' + rows.length + ')' : ''), cols, rows: rows.map(map),
        links: rows.map(r => ['open', type + '|' + r.no]), empty: 'None yet.' };
    } catch (err) {
      log.error({ title: 'portal_records related failed: ' + title, details: err });
      return { title, cols, rows: [], empty: 'Could not load from NetSuite.' };
    }
  }
  const st = v => String(v || '-').replace(/^[^:]+ : /, '');
  const money = v => (v === null || v === undefined || v === '' ? '' : { money: Number(v) });

  function related(resource, nsid) {
    const id = Number(nsid);
    const TX = "FROM transaction t WHERE t.voided = 'F' AND ";
    switch (resource) {
      case 'opportunities': return [
        relTran('Specification slips', "SELECT t.tranid AS no, (SELECT NVL(e.altname, e.entityid) FROM entity e WHERE e.id = t.custbody_itbs_ins_pls_insurer) AS insurer, BUILTIN.DF(t.status) AS status, t.custbody_itbs_ins_pls_premium AS premium " + TX + "t.recordtype = 'customsale_itbs_ins_specif_slip' AND t.custbody_itbs_ins_pls_opportunity = ? ORDER BY t.id DESC",
          [id], 'specs', ['ID', 'Insurer', 'Status', 'Premium'], r => [r.no, r.insurer || '-', st(r.status), money(r.premium)]),
        relTran('Quotations', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, t.foreigntotal AS total " + TX + "t.type = 'Estimate' AND NVL(t.custbody_itbs_ins_pls_opportunity, t.opportunity) = ? ORDER BY t.id DESC",
          [id], 'quotations', ['Estimate #', 'Stage', 'Total'], r => [r.no, st(r.status), money(r.total)])];
      case 'customers': return [
        relTran('Policies', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, t.enddate AS dto, t.foreigntotal AS total " + TX + "t.recordtype = 'customsale_itbs_ins_sales_policy' AND t.entity = ? ORDER BY t.id DESC",
          [id], 'policies', ['Policy #', 'Status', 'Expiry', 'Premium'], r => [r.no, st(r.status), r.dto || '', money(r.total)])
      ].concat(related('prospects', nsid));
      case 'prospects': case 'leads': return [
        relTran('Opportunities', "SELECT t.tranid AS no, BUILTIN.DF(t.custbody_itbs_ins_policy_class) AS pc, BUILTIN.DF(t.entitystatus) AS status, t.projectedtotal AS amount " + TX + "t.type = 'Opprtnty' AND t.entity = ? ORDER BY t.id DESC",
          [id], 'opportunities', ['ID', 'Policy Class', 'Status', 'Amount'], r => [r.no, r.pc || '-', r.status || '-', money(r.amount)]),
        relTran('Quotations', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, t.foreigntotal AS total " + TX + "t.type = 'Estimate' AND t.entity = ? ORDER BY t.id DESC",
          [id], 'quotations', ['Estimate #', 'Stage', 'Total'], r => [r.no, st(r.status), money(r.total)]),
        relTran('Risk assessments', "SELECT NVL(r.name, 'CRA-' || r.id) AS no, BUILTIN.DF(r.custrecord_itbs_risk_assess_risk_level) AS lvl, BUILTIN.DF(r.custrecord_itbs_ins_approval_status_risk) AS status, r.custrecord_itbs_ins_risk_assmt_date AS d FROM customrecord_itbs_ins_risk_assessment r WHERE r.custrecord_itbs_ins_risk_assmt_customer = ? ORDER BY r.id DESC",
          [id], 'cra', ['ID', 'Risk level', 'Status', 'Date'], r => [r.no, r.lvl || '-', r.status || '-', r.d || ''])];
      case 'specs': return [
        relTran('Quotations', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, t.foreigntotal AS total " + TX + "t.type = 'Estimate' AND t.custbody_itbs_ins_specification_slip = ? ORDER BY t.id DESC",
          [id], 'quotations', ['Estimate #', 'Stage', 'Total'], r => [r.no, st(r.status), money(r.total)])];
      case 'quotations': return [
        relTran('Placing orders', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, ABS(t.foreigntotal) AS total " + TX + "t.type = 'PurchOrd' AND t.custbody_itbs_sib_reference_quote = ? ORDER BY t.id DESC",
          [id], 'placing', ['ID', 'Status', 'Premium'], r => [r.no, st(r.status), money(r.total)])];
      case 'placing': return [
        relTran('Vendor bills', "SELECT DISTINCT t.tranid AS no, BUILTIN.DF(t.status) AS status, ABS(t.foreigntotal) AS total, t.id FROM transaction t JOIN transactionline tl ON tl.transaction = t.id WHERE t.type = 'VendBill' AND tl.createdfrom = ? ORDER BY t.id DESC",
          [id], 'bills', ['Bill #', 'Status', 'Amount'], r => [r.no, st(r.status), money(r.total)]),
        relTran('Policies', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, t.foreigntotal AS total, t.enddate AS dto " + TX + "t.recordtype = 'customsale_itbs_ins_sales_policy' AND t.custbody_itbs_ins_placing_order_po = ? ORDER BY t.id DESC",
          [id], 'policies', ['Policy #', 'Status', 'Expiry', 'Premium'], r => [r.no, st(r.status), r.dto || '', money(r.total)])];
      case 'policies': return [
        relTran('Endorsements', "SELECT NVL(r.name, 'END-' || r.id) AS no, BUILTIN.DF(r.custrecord_itbs_endorsement_type) AS kind, BUILTIN.DF(r.custrecord_itbs_endorsement_status) AS status, r.custrecord_itbs_ins_diff_sum_insured AS delta FROM customrecord_itbs_ins_endorsement r WHERE r.custrecord_itbs_ins_policy_no = ? ORDER BY r.id DESC",
          [id], 'endorsements', ['ID', 'Type', 'Status', 'Sum insured Δ'], r => [r.no, r.kind || '-', r.status || '-', money(r.delta)]),
        relTran('Claims', "SELECT NVL(r.name, 'CLM-' || r.id) AS no, BUILTIN.DF(r.custrecord_itbs_type) AS kind, BUILTIN.DF(r.custrecord268) AS status, r.custrecord_itbs_ins_claim_amount_payable AS amt FROM customrecord_itbs_claim_form_motor r WHERE r.custrecord_itbs_policy_number = ? ORDER BY r.id DESC",
          [id], 'claims', ['Claim #', 'Loss type', 'Status', 'Amount payable'], r => [r.no, r.kind || '-', r.status || '-', money(r.amt)]),
        relTran('Invoices', "SELECT DISTINCT t.tranid AS no, BUILTIN.DF(t.status) AS status, t.foreigntotal AS total, t.foreignamountunpaid AS bal, t.id FROM transaction t JOIN transactionline tl ON tl.transaction = t.id WHERE t.type = 'CustInvc' AND tl.createdfrom = ? ORDER BY t.id DESC",
          [id], 'invoices', ['Invoice #', 'Status', 'Amount', 'Balance'], r => [r.no, st(r.status), money(r.total), money(r.bal)])];
      case 'invoices': return [
        relTran('Payments', "SELECT t.tranid AS no, BUILTIN.DF(t.status) AS status, ABS(t.foreigntotal) AS total, t.trandate AS d FROM previoustransactionlink ptl JOIN transaction t ON t.id = ptl.nextdoc WHERE ptl.previousdoc = ? AND t.type = 'CustPymt' ORDER BY t.id DESC",
          [id], 'payments', ['Payment #', 'Status', 'Date', 'Amount'], r => [r.no, st(r.status), r.d || '', money(r.total)])];
      default: return [];
    }
  }

  /** A compliance document's file name without the portal's filing prefix ("leads_LEAD-SIB-3576_"). */
  const docName = n => String(n || '').replace(/^[a-z]+_[A-Z]+-SIB-[^_]+_/, '');

  /**
   * The lead/prospect Risk assessments and Compliance subtabs, from NetSuite's SIB Lead Form's
   * Compliance tab: Risk assessments as their own subtab (each opens its assessment), and the
   * Compliance subtab with only the Compliance Items; each item's Document opens from there
   * (the lead's Attachments list leaves those documents out, see portal_files).
   */
  function complianceTabs(nsid) {
    const id = Number(nsid);
    const part = (title, sql, cols, map, type, empty) => {
      try {
        const rows = run(sql, [id]);
        return { title, cols, rows: rows.map(map), links: type ? rows.map(r => ['open', type + '|' + r.no]) : null, empty,
          files: rows.map(r => (r.docid ? String(r.docid) : '')) };
      } catch (err) {
        log.error({ title: 'portal_records compliance tab: ' + title, details: err });
        return { title, cols, rows: [], links: null, empty: 'Could not load from NetSuite.', files: [] };
      }
    };
    const risk = part('Risk assessments',
      "SELECT NVL(r.name, 'CRA-' || r.id) AS no, BUILTIN.DF(r.custrecord_itbs_ins_risk_assmt_revw_type) AS rtype," +
      " r.custrecord_itbs_ins_risk_assmt_date AS d, BUILTIN.DF(r.custrecord_itbs_risk_assess_risk_level) AS lvl," +
      " BUILTIN.DF(r.custrecord_itbs_ins_approval_status_risk) AS status, BUILTIN.DF(r.custrecord_itbs_ins_next_app_risk_ass) AS nxt," +
      " r.custrecord_itbs_ins_reject_reason AS rej" +
      " FROM customrecord_itbs_ins_risk_assessment r WHERE r.custrecord_itbs_ins_risk_assmt_customer = ? AND r.isinactive = 'F' ORDER BY r.id DESC",
      ['ID', 'Review type', 'Assessment date', 'Risk level', 'Approval status', 'Next approver', 'Reject reason'],
      r => [r.no, r.rtype || '', r.d || '', r.lvl || '', r.status || '', r.nxt || '', r.rej || ''],
      'cra', 'No risk assessments yet.');
    const items = part('Compliance items',
      "SELECT BUILTIN.DF(r.custrecord1_3) AS item, r.custrecord31 AS docid, (SELECT f.name FROM file f WHERE f.id = r.custrecord31) AS doc, r.custrecord32 AS ref, r.custrecord33 AS ddate," +
      " r.custrecord4 AS expiry, BUILTIN.DF(r.custrecord2) AS status" +
      " FROM customrecord_itbs_ins_compliance r WHERE r.custrecord7 = ? AND r.isinactive = 'F' ORDER BY r.id",
      ['Compliance item', 'Document', 'Reference', 'Document date', 'Expiry date', 'Status'],
      r => [r.item || '', docName(r.doc), r.ref || '', r.ddate || '', r.expiry || '', r.status || ''],
      null, 'No compliance items yet.');
    return [
      { title: 'Risk assessments' + (risk.rows.length ? ' (' + risk.rows.length + ')' : ''), cols: risk.cols, rows: risk.rows, links: risk.links, empty: risk.empty },
      { title: 'Compliance' + (items.rows.length ? ' (' + items.rows.length + ')' : ''), cols: [], rows: [], empty: '',
        compliance: { parts: [items] } }
    ];
  }

  /** Endorsement vehicle lines, with the difference recomputed (A5). */
  function endorsementLines(rec) {
    const sub = 'recmachcustrecord_itbs_ins_endorsement_id';
    let n = 0;
    try { n = rec.getLineCount({ sublistId: sub }); } catch (e) { return null; }
    const raw = [];
    for (let i = 0; i < n; i++) {
      const g = f => { try { return rec.getSublistValue({ sublistId: sub, fieldId: f, line: i }); } catch (e) { return ''; } };
      raw.push({ current: g('custrecord_itbs_ins_sum_insured_fleet'), next: g('custrecord_itbs_ins_new_sum_insured_flee'), stored: g('custrecord_itbs_ins_difference_sum_insur') });
    }
    const calc = valid.endorsementDifference(raw);
    return {
      title: 'Vehicles' + (n ? ' (' + n + ')' : ''), cols: ['Line', 'Current sum insured', 'New sum insured', 'Difference', 'Check'],
      rows: raw.map((l, i) => [String(i + 1), money(l.current), money(l.next), money(calc.lines[i].difference), calc.lines[i].mismatch ? 'Differs from saved value' : 'OK']),
      empty: 'No vehicle lines.'
    };
  }

  /**
   * @param {string} resource portal list key
   * @param {Object} row portal_data row (has nsid)
   */
  function getRecord(resource, row) {
    const nsType = NS_TYPE[resource];
    const rec = record.load({ type: nsType, id: Number(row.nsid) });
    let layout = GROUPS[resource] || [];
    let claimType = '';
    if (resource === 'claims') {
      let tx = '';
      try { tx = String(rec.getText({ fieldId: 'custrecord_itbs_type' }) || ''); } catch (e) { tx = ''; }
      claimType = /non/i.test(tx) ? 'Non-Motor' : 'Motor';
      layout = CLAIM_LAYOUT[claimType === 'Motor' ? 'motor' : 'nonMotor'];
    }
    if (resource === 'specs') {
      let nonMotor = false;
      try { nonMotor = Number(rec.getValue({ fieldId: 'customform' })) === 291 || /non/i.test(String(rec.getText({ fieldId: 'custbody_itbs_ins_type_motor_non_motor' }) || '')); } catch (e) { nonMotor = false; }
      if (nonMotor) layout = GROUPS.specsNonMotor;
    }
    if (resource === 'policies') {
      let nonMotor = false;
      try { nonMotor = Number(rec.getValue({ fieldId: 'customform' })) === 287 || /non/i.test(String(rec.getText({ fieldId: 'custbody_itbs_ins_type_motor_non_motor' }) || '')); } catch (e) { nonMotor = false; }
      if (nonMotor) layout = GROUPS.policiesNonMotor;
    }
    if (resource === 'customers') {
      let person = false;
      try { person = rec.getValue({ fieldId: 'isperson' }) === 'T' || rec.getValue({ fieldId: 'isperson' }) === true; } catch (e) { person = false; }
      layout = CUSTOMER_GROUPS[person ? 'person' : 'company'];
    }
    if (resource === 'leads' || resource === 'prospects') {
      // An individual has no company name; a company has no first/last name.
      let person = false;
      try { person = rec.getValue({ fieldId: 'isperson' }) === 'T' || rec.getValue({ fieldId: 'isperson' }) === true; } catch (e) { person = false; }
      const drop = person ? ['companyname'] : ['firstname', 'lastname'];
      if (resource === 'prospects') {
        layout = [['Primary Information', person ? PROSPECT_PERSON : PROSPECT_COMPANY],
          ['Email | Phone | Address', person ? ['email', 'altemail', 'phone', 'altphone', 'mobilephone', 'homephone', 'fax', 'defaultaddress'] : ['email', 'phone', 'altphone', 'mobilephone', 'fax', 'defaultaddress']]]
          .concat(PROSPECT_REST, CUSTOMER_TABS);
      }
      layout = layout.map(g => [g[0], g[1].filter(fid => drop.indexOf(fid) < 0)].concat(g.slice(2)));
    }
    // g[2] (optional): where the 2nd and 3rd columns start, for a form laid out in columns like NetSuite's.
    let groups = layout.map(g => ({
      title: g[0], fields: g[1].map((fid, i) => {
        const f = fieldOut(rec, fid);
        if (f && g[2]) f.col = i < g[2][0] ? 0 : i < g[2][1] ? 1 : 2;
        return f;
      }).filter(Boolean)
    }));
    if (resource === 'specs') {
      // A few boxes have two possible field ids (e.g. driver name): show each label once, the one with a value.
      const best = {};
      groups.forEach(g => g.fields.forEach(f => { if (!best[f.label] || (best[f.label].value === '' && f.value !== '')) best[f.label] = f; }));
      // Only what the slip holds: an empty box (or an unticked Fleet) is left off.
      groups = groups.map(g => ({ title: g.title, fields: g.fields.filter(f => best[f.label] === f && f.value !== '' && !(f.fid === 'custbody_itbs_ins_fleet' && f.value === 'No')) }));
    }
    if (resource === 'claims') {
      // The insured opens the customer, the vehicle opens its Vehicle Insured page.
      groups.forEach(g => g.fields.forEach(f => {
        if (!f.value) return;
        if (f.fid === 'custrecord_itbs_name_of_insured') {
          const no = String(f.value).split(' ')[0];
          if (/^\d+$/.test(no)) f.link = { type: 'customers', id: 'CUS/SIB/' + no };
        } else if (f.fid === 'custrecord_itbs_vehicle') {
          let vid = '';
          try { vid = rec.getValue({ fieldId: 'custrecord_itbs_vehicle' }); } catch (e) { vid = ''; }
          if (vid) f.link = { type: 'vehicle', id: String(vid) };
        }
      }));
    }
    groups = groups.filter(g => g.fields.length);
    // A prospect's PEP / Insurance Information / Source of Funds And Wealth sections are subtabs, as on the form.
    let tabSubs = [];
    if (resource === 'prospects') {
      tabSubs = groups.filter(g => PROSPECT_TAB_TITLES.indexOf(g.title) >= 0).map(g => ({ title: g.title, cols: [], rows: [], empty: '', fields: g.fields }));
      groups = groups.filter(g => PROSPECT_TAB_TITLES.indexOf(g.title) < 0);
    }

    const summary = (SUMMARY[resource] || []).map(s => {
      let v; try { v = rec.getValue({ fieldId: s[0] }); } catch (e) { v = ''; }
      if (v === '' || v === null || v === undefined) return null;
      return [s[1], { money: Math.abs(Number(v)) }, s[2]];
    }).filter(Boolean);

    let subs = [];
    if (!ENTITY.includes(resource) && !CUSTOM.includes(resource) && resource !== 'payments') {
      // Quotations and opportunities show NetSuite's own item columns (the table scrolls sideways); other transactions the short set.
      const ITEM_COLS = resource === 'quotations' || resource === 'opportunities'
        ? ['item', 'description', 'quantity', 'units', 'class', 'price', 'rate', 'amount', 'taxcode', 'taxrate1', 'tax1amt', 'grossamt',
          'department', 'location', 'custcol_itbs_related_item']
        : resource === 'specs' ? ['item', 'description', 'quantity', 'rate', 'amount', 'custcol_itbs_related_item']
        : ['item', 'description', 'quantity', 'rate', 'amount'];
      const items = linesOut(rec, 'item', ITEM_COLS, 'Items', resource === 'specs' ? { plainQty: true } : null);
      if (items) subs.push(items);
      if (resource === 'bills') { const ex = linesOut(rec, 'expense', ['account', 'memo', 'amount'], 'Expenses'); if (ex && ex.rows.length) subs.push(ex); }
    }
    if (resource === 'payments') {
      const ap = linesOut(rec, 'apply', ['apply', 'refnum', 'applydate', 'total', 'due', 'amount'], 'Applied to');
      if (ap) { ap.rows = ap.rows.filter(r => r[0] === 'Yes').map(r => r.slice(1)); ap.cols = ap.cols.slice(1); subs.push(ap); }
    }
    if (resource === 'cra') {
      // NetSuite's Risk Results subtab: Risk Factors | Category | Risk Scoring.
      const risks = linesOut(rec, 'recmachcustrecord_itbs_ins_risk_assessmet_par',
        ['custrecord_itbs_ins_risk_assmnt_risks', 'custrecord_itbs_ins_risk_assmnt_fsection', 'custrecord_itbs_ins_risk_assmt_scoring'], 'Risk Results');
      if (risks) subs.push(risks);
    }
    if (resource === 'endorsements') { const el = endorsementLines(rec); if (el) subs.push(el); }
    if (resource === 'customers') {
      // The Compliance subtab: the customer's Compliance Items records.
      try {
        const rows = run("SELECT r.id, BUILTIN.DF(r.custrecord1_3) AS item, r.custrecord31 AS docid, (SELECT f.name FROM file f WHERE f.id = r.custrecord31) AS doc, r.custrecord32 AS ref," +
          " r.custrecord33 AS ddate, BUILTIN.DF(r.custrecord3) AS loc, r.custrecord4 AS expiry, r.custrecord5 AS override, BUILTIN.DF(r.custrecord2) AS status" +
          " FROM customrecord_itbs_ins_compliance r WHERE r.custrecord7 = ? AND r.isinactive = 'F' ORDER BY r.id", [Number(row.nsid)]);
        // Shown like a lead's Compliance tab, so each Document opens in the portal.
        subs.push({ title: 'Compliance items' + (rows.length ? ' (' + rows.length + ')' : ''), cols: [], rows: [], empty: '',
          compliance: { parts: [{ title: 'Compliance items',
            cols: ['Compliance Item', 'Document', 'Document Reference', 'Document Date', 'General Location', 'Expiry Date', 'Override Date', 'Status'],
            rows: rows.map(r => [r.item || '', docName(r.doc), r.ref || '', r.ddate || '', r.loc || '', r.expiry || '', r.override || '', r.status || '']),
            files: rows.map(r => (r.docid ? String(r.docid) : '')), links: null,
            empty: 'No compliance items yet. Use Edit to add them.' }] } });
      } catch (e) { log.error({ title: 'portal_records compliance items', details: e }); }
    }
    if (resource === 'specs' || resource === 'endorsements') {
      try {
        const cv = resource === 'specs' ? portalCovers.slipCovers(row.nsid) : portalCovers.endoCovers(row.nsid);
        subs.push({ title: 'Cover details' + (cv.length ? ' (' + cv.length + ')' : ''), cols: ['Policy type', 'Cover type', 'Cover', 'Sum insured', 'Premium'],
          rows: cv.map(c => [c.policyTypeName || '-', c.coverTypeName || '-', c.name || '-', c.sumInsured === '' ? '-' : money(c.sumInsured), c.premium === '' ? '-' : money(c.premium)]),
          empty: 'No cover details yet. Use Cover details to add them.' });
      } catch (e) { log.debug('cover details not loaded', e.message); }
    }
    let rel = related(resource, row.nsid);
    // Leads and prospects: Risk assessments (with NetSuite's full columns) and Compliance subtabs.
    if (resource === 'leads' || resource === 'prospects') {
      rel = rel.filter(s => !/^Risk assessments/.test(s.title)).concat(complianceTabs(row.nsid));
    }
    if (resource === 'prospects') {
      // Same order as the form: PEP, Compliance, Insurance Information, Source of Funds And Wealth, then the rest.
      const tab = t => tabSubs.filter(x => x.title === t);
      const comp = rel.filter(x => /^Compliance/.test(x.title)), others = rel.filter(x => !/^Compliance/.test(x.title));
      rel = tab('Politically Exposed Person').concat(comp, tab('Insurance Information'), tab('Source of Funds And Wealth'), others);
    }
    subs = subs.concat(rel);

    let nsUrl = '';
    try { nsUrl = url.resolveRecord({ recordType: nsType, recordId: Number(row.nsid), isEditMode: false }); } catch (e) { nsUrl = ''; }

    let customerId = null;
    try {
      const cf = { placing: 'custbody_itbs_ins_customer_insured', bills: 'custbody_itbs_ins_customer_insured', payments: 'customer',
        cra: 'custrecord_itbs_ins_risk_assmt_customer', endorsements: 'custrecord_itbs_ins_client_name', claims: 'custrecord_itbs_name_of_insured' }[resource] || 'entity';
      customerId = ENTITY.includes(resource) ? Number(row.nsid) : (rec.getValue({ fieldId: cf }) || null);
    } catch (e) { customerId = null; }

    // Who Email goes to by default, as in NetSuite: the record's own Email
    // field (a transaction copies it from the customer), else the customer's.
    let emailTo = '';
    try { emailTo = String(rec.getValue({ fieldId: 'email' }) || ''); } catch (e) { emailTo = ''; }
    if (!emailTo && customerId) {
      try {
        const er = query.runSuiteQL({ query: 'SELECT email FROM entity WHERE id = ?', params: [Number(customerId)] }).asMappedResults();
        emailTo = er.length && er[0].email ? String(er[0].email) : '';
      } catch (e) { emailTo = ''; }
    }

    return { groups, summary, subs, nsUrl, nsType, customerId, emailTo, claimType };
  }

  return { getRecord, NS_TYPE, typeOf };
});
