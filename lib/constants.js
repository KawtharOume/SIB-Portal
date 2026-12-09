/**
 * SIB Operations Portal - shared identifiers.
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define([], () => Object.freeze({

  RECORD: {
    LEAD:         'lead',
    OPPORTUNITY:  'opportunity',
    SPEC_SLIP:    'customsale_itbs_ins_specif_slip',
    QUOTATION:    'estimate',
    PROSPECT:     'prospect',
    PLACING:      'purchaseorder',
    VENDOR_BILL:  'vendorbill',
    POLICY:       'customsale_itbs_ins_sales_policy',
    INVOICE:      'invoice',
    PAYMENT:      'customerpayment',
    ENDORSEMENT:  'customrecord_itbs_ins_endorsement',
    CLAIM_MOTOR:  'customrecord_itbs_claim_form_motor',
    PORTAL_ROLE:  'customrecord_itbs_smp_role',
    AUDIT_LOG:    'customrecord_itbs_portal_audit_log',
    APPR_MATRIX:  'customrecord_itbs_app_rule_matrix',
    APPR_LINE:    'customrecord_itbs_app_rule_matrix_lin'
  },

  // Verified against a live ITBS portal deployment.
  AUDIT: {
    ACTION:    'custrecord_itbs_al_action',
    MODULE:    'custrecord_itbs_al_module',
    RESULT:    'custrecord_itbs_al_result',
    MESSAGE:   'custrecord_itbs_al_message',
    REC_TYPE:  'custrecord_itbs_al_record_type',
    REC_ID:    'custrecord_itbs_al_record_id',
    USER_ID:   'custrecord_itbs_al_user_id',
    USER_NAME: 'custrecord_itbs_al_user_name',
    IP:        'custrecord_itbs_al_ip_address',
    DETAILS:   'custrecord_itbs_al_details'
  },

  RESULT: { SUCCESS: 'Success', FAILURE: 'Failure' },

  // Username/password portal login (customrecord_itbs_portal_access), for
  // when there's no native NetSuite session to read (e.g. Available Without
  // Login). ROLE points at RECORD.PORTAL_ROLE above - the same SIB Portal
  // Role records the native-session path already resolves capabilities
  // from, matched by internal ID here rather than by name.
  ACCESS: {
    RECORD:      'customrecord_itbs_portal_access',
    EMPLOYEE:    'custrecord_itbs_sib_portal_employee',
    PASSWORD:    'custrecord_itbs_sib_portal_pw',
    ROLE:        'custrecord_itbs_kh_him_role',
    GOOGLE_AUTH: 'custrecord_itbs_kh_google_auth',
    AUTH_SECRET: 'custrecord_itbs_kh_auth_secret',
    DEPARTMENT:  'custrecord_itbs_sib_portal_department'
  },

  AUTH_COOKIE_NAME: 'sibauth',
  AUTH_TOKEN_TTL_MS: 2 * 24 * 60 * 60 * 1000, // 2 days, matches the cookie's Max-Age

  // Portal capability flags on the portal role record.
  CAP: {
    DASHBOARD:      'custrecord_itbs_dashboard',
    APPROVE_PO:     'custrecord_itbs_approve_purchase_order',
    VIEW_ALL_TRAN:  'custrecord_itbs_view_all_transaction',
    VIEW_EDIT_INV:  'custrecord_itbs_view_edit_invoice',
    DEPARTMENTS:    'custrecord_itbs_department'
  },

  // PO status keys - CONFIRM against the account's approval config.
  STATUS: { PO_PENDING_APPROVAL: 'PurchOrd:A', PO_PENDING_RECEIPT: 'PurchOrd:B' },

  STAGES: ['leads','opportunities','specs','quotations','cra','prospects',
           'placing','bills','policies','invoices','payments']
}));
