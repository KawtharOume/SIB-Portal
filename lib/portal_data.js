/**
 * Live list data for the portal's data Suitelet (A2/A3) - all 13 lists,
 * Safelane Insurance Brokers only (subsidiary 11), pulled straight from
 * NetSuite on every request.
 *
 * Every list takes the same filters, applied in SuiteQL as bind
 * parameters (nothing from the browser is pasted into the SQL):
 *   q            search text (record number, client, insurer...)
 *   from, to     record date range, YYYY-MM-DD (the portal defaults to the last 30 days)
 *   status       status text, or a status id for opportunities
 *   rep          sales rep (employee id)
 *   insurer      insurer (vendor id)
 *   policyClass  class id
 *   line         'Motor' | 'Non-Motor'
 *   dept         department id (opportunities)
 *   closeFrom, closeTo   expected close range (opportunities)
 *   etype        'Company' | 'Individual' (customers)
 * and the user's scope from portal_perms (A7): 'own' = records whose sales
 * rep (or whose client's sales rep) is the user, 'team' = the same for any
 * employee in the role's departments, 'all' = no limit.
 *
 * SQL aliases are plain lowercase on purpose - this account's query layer
 * lowercases them anyway - and shape(row) builds the camelCase objects
 * portal.html's F[type] expects. Each row also carries nsid (internal id).
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  const MAX_PAGE_SIZE = 100;
  const DEFAULT_PAGE_SIZE = 25;
  const SUBSIDIARY = 11; // Safelane Insurance Brokers Ltd

  // Name of an entity (customer, vendor, employee) by internal id. BUILTIN.DF
  // on custom entity fields only gives back the entity number, so names come
  // from the entity table instead.
  const ENT = col => `(SELECT NVL(e.altname, e.entityid) FROM entity e WHERE e.id = ${col})`;
  const TRAN = col => `(SELECT x.tranid FROM transaction x WHERE x.id = ${col})`;
  // A transaction's amount before tax, from its item lines (sales lines are negative).
  const QSUB = `(SELECT -SUM(l.foreignamount) FROM transactionline l WHERE l.transaction = t.id AND l.mainline = 'F' AND l.taxline = 'F')`;
  const num = v => (v === null || v === undefined || v === '' ? null : Number(v));
  // "Purchase Order : Pending Supervisor Approval" -> "Pending Supervisor Approval"
  const st = v => String(v === null || v === undefined || v === '' ? '-' : v).replace(/^[^:]+ : /, '');

  // Transactions of one kind, subsidiary 11, one row each (main line).
  const TX_FROM = `FROM transaction t
        JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'`;
  const TX_SUB = `tl.subsidiary = ${SUBSIDIARY}`;

  /*
   * Each resource:
   *   sql    - already ordered, with a /*FILTERS*\/ placeholder
   *   shape  - row -> portal object
   *   f      - the SQL expression behind each filter / the scope
   *            (date, q[], status, statusId, rep, insurer, policyClass, line, dept,
   *             close, client, owner)
   */
  const RESOURCES = {
    leads: {
      sql: `
        SELECT c.id AS nsid, 'LEAD/SIB/' || c.entityid AS id, NVL(c.altname, c.entityid) AS name,
          CASE WHEN c.isperson = 'T' THEN 'Individual' ELSE 'Company' END AS etype,
          NVL(BUILTIN.DF(c.entitystatus), '-') AS status, NVL(BUILTIN.DF(c.salesrep), '-') AS rep,
          NVL(BUILTIN.DF(c.salesreadiness), '-') AS readiness, c.datecreated AS created,
          NVL(c.mobilephone, c.phone) AS mobile, c.email,
          NVL(c.custentity_itbs_customer_nic_passport_id, '-') AS nic,
          NVL(BUILTIN.DF(c.custentity_itbs_nationality), '-') AS nationality,
          NVL(BUILTIN.DF(c.custentity_itbs_ins_occupation), '-') AS occupation
        FROM customer c
        WHERE c.stage = 'LEAD' AND c.isinactive = 'F' AND c.subsidiary = ${SUBSIDIARY} /*FILTERS*/
        ORDER BY c.datecreated DESC, c.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, type: r.etype, status: r.status, line: '-',
        rep: r.rep, readiness: r.readiness, created: r.created,
        mobile: r.mobile || '-', email: r.email || '-',
        nic: r.nic, nationality: r.nationality, occupation: r.occupation
      }),
      f: { date: 'c.datecreated', q: ['c.entityid', 'c.altname', 'c.email', 'c.mobilephone', 'c.custentity_itbs_customer_nic_passport_id'],
        status: 'BUILTIN.DF(c.entitystatus)', rep: 'c.salesrep', client: 'c.id' }
    },

    prospects: {
      sql: `
        SELECT c.id AS nsid, 'PRO/SIB/' || c.entityid AS id, NVL(c.altname, c.entityid) AS name,
          NVL(BUILTIN.DF(c.entitystatus), '-') AS status,
          CASE WHEN c.isperson = 'T' THEN 'Individual' ELSE 'Company' END AS etype,
          NVL(BUILTIN.DF(c.defaultbillingaddress), '-') AS address,
          c.custentityitbs_ins_cra_completed AS cra, NVL(BUILTIN.DF(c.salesrep), '-') AS rep,
          c.datecreated AS created
        FROM customer c
        WHERE c.stage = 'PROSPECT' AND c.isinactive = 'F' AND c.subsidiary = ${SUBSIDIARY} /*FILTERS*/
        ORDER BY c.datecreated DESC, c.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, status: r.status, type: r.etype,
        address: r.address, dsu: '-', cif: r.cra === 'T' ? 'CRA completed' : 'CRA pending',
        rep: r.rep, created: r.created
      }),
      f: { date: 'c.datecreated', q: ['c.entityid', 'c.altname', 'c.email'],
        status: 'BUILTIN.DF(c.entitystatus)', rep: 'c.salesrep', client: 'c.id' }
    },

    // Customers (stage CUSTOMER), individuals and companies. Same "<prefix>/SIB/<number>"
    // id style as leads and prospects.
    customers: {
      sql: `
        SELECT c.id AS nsid, 'CUS/SIB/' || c.entityid AS id, NVL(c.altname, c.entityid) AS name,
          CASE WHEN c.isperson = 'T' THEN 'Individual' ELSE 'Company' END AS etype,
          NVL(BUILTIN.DF(c.entitystatus), '-') AS status, NVL(BUILTIN.DF(c.category), '-') AS category,
          NVL(c.mobilephone, c.phone) AS phone, c.email,
          CASE WHEN c.isperson = 'T' THEN c.custentity_itbs_customer_nic_passport_id ELSE c.custentity_itbs_brn_number END AS idno,
          NVL(BUILTIN.DF(c.salesrep), '-') AS rep, c.custentityitbs_ins_cra_completed AS cra, c.datecreated AS created
        FROM customer c
        WHERE c.stage = 'CUSTOMER' AND c.isinactive = 'F' AND c.subsidiary = ${SUBSIDIARY} /*FILTERS*/
        ORDER BY c.datecreated DESC, c.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, type: r.etype, status: r.status, category: r.category,
        phone: r.phone || '-', email: r.email || '-', idno: r.idno || '-', rep: r.rep,
        cra: r.cra === 'T' ? 'CRA completed' : 'CRA pending', created: r.created
      }),
      f: { date: 'c.datecreated', q: ['c.entityid', 'c.altname', 'c.email', 'c.mobilephone', 'c.phone',
          'c.custentity_itbs_customer_nic_passport_id', 'c.custentity_itbs_brn_number'],
        status: 'BUILTIN.DF(c.entitystatus)', rep: 'c.salesrep', client: 'c.id', etype: 'c.isperson' }
    },

    opportunities: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS name,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_policy_class), '-') AS policyclass,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor), '-') AS etype,
          NVL(BUILTIN.DF(t.entitystatus), '-') AS status,
          COALESCE(NULLIF(t.projectedtotal, 0),
            (SELECT MAX(est.foreigntotal) FROM transaction est WHERE est.type = 'Estimate' AND NVL(est.custbody_itbs_ins_pls_opportunity, est.opportunity) = t.id), 0) AS amount,
          t.probability * 100 AS probability, t.expectedclosedate AS expclose,
          NVL(BUILTIN.DF(tl.department), '-') AS dept, NVL(BUILTIN.DF(tl.location), '-') AS location,
          NVL(BUILTIN.DF(tl.class), '-') AS cls, NVL(BUILTIN.DF(tl.subsidiary), '-') AS subsidiary,
          NVL(BUILTIN.DF(t.employee), '-') AS rep, t.trandate AS created,
          BUILTIN.DF(t.winlossreason) AS winloss
        ${TX_FROM}
        WHERE t.type = 'Opprtnty' AND t.voided = 'F' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, policyClass: r.policyclass, type: r.etype,
        status: r.status, amount: Number(r.amount) || 0,
        probability: Math.round(Number(r.probability) || 0), expClose: r.expclose,
        lead: '', dept: r.dept, location: r.location, cls: r.cls, subsidiary: r.subsidiary, rep: r.rep, created: r.created,
        winLoss: r.winloss || ''
      }),
      f: { date: 't.trandate', close: 't.expectedclosedate', q: ['t.tranid', ENT('t.entity')],
        status: 'BUILTIN.DF(t.entitystatus)', statusId: 't.entitystatus', rep: 't.employee',
        dept: 'tl.department', policyClass: 't.custbody_itbs_ins_policy_class',
        line: 'BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor)', client: 't.entity' }
    },

    specs: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS name,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_policy_class), NVL(BUILTIN.DF(tl.class), '-')) AS policyclass,
          NVL(${ENT('t.custbody_itbs_ins_pls_insurer')}, '-') AS insurer,
          NVL(BUILTIN.DF(t.status), '-') AS status,
          t.custbody_itbs_ins_pls_premium AS premium, t.custbody_itbs_ins_pls_sum_insured AS suminsured,
          NVL(${TRAN('t.custbody_itbs_ins_pls_opportunity')}, '-') AS opportunity,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor), '-') AS etype,
          t.trandate AS created
        ${TX_FROM}
        WHERE t.recordtype = 'customsale_itbs_ins_specif_slip' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, policyClass: r.policyclass, insurer: r.insurer,
        status: st(r.status), premium: num(r.premium), sumInsured: num(r.suminsured),
        opportunity: r.opportunity, type: r.etype, created: r.created
      }),
      f: { date: 't.trandate', q: ['t.tranid', ENT('t.entity'), ENT('t.custbody_itbs_ins_pls_insurer')],
        status: 'BUILTIN.DF(t.status)', rep: 't.employee', insurer: 't.custbody_itbs_ins_pls_insurer',
        policyClass: 'NVL(t.custbody_itbs_ins_policy_class, tl.class)',
        line: 'BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor)', client: 't.entity' }
    },

    // subtotal + tax add back up to NetSuite's own total (portal.html's
    // cells() shows subtotal + tax). The subtotal is summed from the item
    // lines: t.taxtotal can't be read from scripts in this account
    // ("Field is removed"), and the tax is the rest of the total.
    quotations: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS name,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_policy_class), '-') AS policyclass,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor), '-') AS etype,
          NVL(BUILTIN.DF(t.entitystatus), '-') AS status, NVL(BUILTIN.DF(t.status), '-') AS stage,
          NVL(${QSUB}, t.foreigntotal) AS subtotal,
          t.foreigntotal - NVL(${QSUB}, t.foreigntotal) AS tax,
          NVL(${TRAN('t.custbody_itbs_ins_specification_slip')}, '-') AS spec,
          NVL(${TRAN('NVL(t.custbody_itbs_ins_pls_opportunity, t.opportunity)')}, '-') AS opportunity,
          NVL(${TRAN('t.custbody_itbs_placing_orde_ref')}, '') AS placing,
          t.trandate AS created, NVL(BUILTIN.DF(t.employee), '-') AS rep
        ${TX_FROM}
        WHERE t.type = 'Estimate' AND t.voided = 'F' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, policyClass: r.policyclass, type: r.etype,
        status: r.status, stage: st(r.stage),
        subtotal: Number(r.subtotal) || 0, tax: Number(r.tax) || 0,
        spec: r.spec, opportunity: r.opportunity, placing: r.placing, created: r.created, rep: r.rep
      }),
      // Stage = the quotation's sales status (03-Proposal), shown in the Stage column;
      // status = its document status (Processed), shown in the Status column.
      f: { date: 't.trandate', q: ['t.tranid', ENT('t.entity')], status: 'BUILTIN.DF(t.status)', rep: 't.employee',
        stage: 'BUILTIN.DF(t.entitystatus)',
        policyClass: 't.custbody_itbs_ins_policy_class', line: 'BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor)',
        client: 't.entity' }
    },

    cra: {
      sql: `
        SELECT r.id AS nsid, NVL(r.name, 'CRA-' || r.id) AS id, NVL(c.altname, c.entityid) AS name,
          NVL(BUILTIN.DF(r.custrecord_itbs_ins_risk_assmnt_profile), '-') AS profile,
          NVL(BUILTIN.DF(r.custrecord_itbs_risk_assess_risk_level), '-') AS risk,
          NVL(BUILTIN.DF(r.custrecord_itbs_ins_approval_status_risk), '-') AS status,
          r.custrecord_itbs_risk_assess_totat_score AS score,
          r.custrecord_itbs_ins_risk_assmt_date AS created,
          NVL(BUILTIN.DF(r.custrecord_itbs_ins_next_app_risk_ass), '-') AS nextapprover,
          r.custrecord_itbs_ins_risk_assessor_note AS notes,
          r.custrecord_itbs_ins_next_app_risk_ass AS nextapproverid
        FROM customrecord_itbs_ins_risk_assessment r
        JOIN customer c ON c.id = r.custrecord_itbs_ins_risk_assmt_customer
        WHERE r.isinactive = 'F' AND c.subsidiary = ${SUBSIDIARY} /*FILTERS*/
        ORDER BY r.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, policyClass: r.profile, risk: r.risk, status: r.status,
        score: num(r.score), created: r.created, nextApprover: r.nextapprover, notes: r.notes || '-',
        nextApproverId: Number(r.nextapproverid) || 0
      }),
      f: { date: 'r.created', q: ['r.name', 'c.altname', 'c.entityid'],
        status: 'BUILTIN.DF(r.custrecord_itbs_ins_approval_status_risk)', client: 'c.id', owner: 'r.owner',
        profile: 'BUILTIN.DF(r.custrecord_itbs_ins_risk_assmnt_profile)', risk: 'r.custrecord_itbs_risk_assess_risk_level' }
    },

    placing: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.custbody_itbs_ins_customer_insured')}, '-') AS name,
          NVL(${ENT('t.entity')}, '-') AS insurer,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_policy_class), NVL(BUILTIN.DF(tl.class), '-')) AS policyclass,
          NVL(BUILTIN.DF(t.status), '-') AS status, NVL(BUILTIN.DF(t.approvalstatus), '-') AS approval,
          ABS(t.foreigntotal) AS premium,
          NVL(${TRAN('t.custbody_itbs_sib_reference_quote')}, '-') AS quotation,
          t.trandate AS created, NVL(BUILTIN.DF(t.employee), '-') AS rep,
          NVL(BUILTIN.DF(t.nextapprover), '-') AS nextapprover
        ${TX_FROM}
        WHERE t.type = 'PurchOrd' AND t.custbody_itbs_ins_customer_insured IS NOT NULL AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, insurer: r.insurer, policyClass: r.policyclass,
        status: st(r.status), approval: r.approval, premium: Number(r.premium) || 0, quotation: r.quotation,
        created: r.created, rep: r.rep, nextApprover: r.nextapprover
      }),
      f: { date: 't.trandate', q: ['t.tranid', ENT('t.custbody_itbs_ins_customer_insured'), ENT('t.entity')],
        status: 'BUILTIN.DF(t.status)', rep: 't.employee', insurer: 't.entity',
        policyClass: 'NVL(t.custbody_itbs_ins_policy_class, tl.class)',
        line: 'BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor)', client: 't.custbody_itbs_ins_customer_insured' }
    },

    bills: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS insurer,
          NVL(${ENT('t.custbody_itbs_ins_customer_insured')}, '-') AS name,
          NVL(${TRAN('tl.createdfrom')}, '-') AS placing,
          NVL(BUILTIN.DF(t.status), '-') AS status, ABS(t.foreigntotal) AS net,
          ABS(t.foreignamountunpaid) AS balance, t.trandate AS bdate, t.duedate AS due
        ${TX_FROM}
        WHERE t.type = 'VendBill' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, insurer: r.insurer, name: r.name, placing: r.placing, status: st(r.status),
        net: Number(r.net) || 0, balance: num(r.balance), commission: null, date: r.bdate, due: r.due
      }),
      f: { date: 't.trandate', q: ['t.tranid', ENT('t.entity'), ENT('t.custbody_itbs_ins_customer_insured')],
        status: 'BUILTIN.DF(t.status)', insurer: 't.entity', client: 't.custbody_itbs_ins_customer_insured' }
    },

    policies: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS name,
          NVL(${ENT('t.custbody_itbs_ins_pls_insurer')}, '-') AS insurer, t.otherrefnum AS policyno,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_policy_class), NVL(BUILTIN.DF(tl.class), '-')) AS policyclass,
          CASE WHEN t.custbody_itbs_ins_cancel_policy = 'T' THEN 'Cancelled' ELSE NVL(BUILTIN.DF(t.status), '-') END AS status,
          t.foreigntotal AS premium, t.startdate AS dfrom, t.enddate AS dto,
          NVL(${TRAN('t.custbody_itbs_ins_placing_order_po')}, '-') AS placing,
          NVL(BUILTIN.DF(t.custbody_itbs_ins_renew_flag), '-') AS renewal
        ${TX_FROM}
        WHERE t.recordtype = 'customsale_itbs_ins_sales_policy' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, insurer: r.insurer, policyNo: r.policyno || '-',
        policyClass: r.policyclass, status: st(r.status), premium: Number(r.premium) || 0,
        from: r.dfrom, to: r.dto, placing: r.placing, renewal: r.renewal
      }),
      f: { date: 't.trandate', q: ['t.tranid', 't.otherrefnum', ENT('t.entity'), ENT('t.custbody_itbs_ins_pls_insurer')],
        status: "CASE WHEN t.custbody_itbs_ins_cancel_policy = 'T' THEN 'Cancelled' ELSE BUILTIN.DF(t.status) END",
        rep: 't.employee', insurer: 't.custbody_itbs_ins_pls_insurer',
        policyClass: 'NVL(t.custbody_itbs_ins_policy_class, tl.class)',
        line: 'BUILTIN.DF(t.custbody_itbs_ins_type_motor_non_motor)', client: 't.entity' }
    },

    invoices: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS name,
          NVL(${TRAN('tl.createdfrom')}, '-') AS policy, NVL(BUILTIN.DF(t.status), '-') AS status,
          ABS(t.foreigntotal) AS amount, t.foreignamountunpaid AS balance,
          t.trandate AS idate, t.duedate AS due,
          NVL(BUILTIN.DF(t.custbody_itbs_invoice_status_mra), '-') AS mra
        ${TX_FROM}
        WHERE t.type = 'CustInvc' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, policy: r.policy, status: st(r.status),
        amount: Number(r.amount) || 0, balance: Number(r.balance) || 0, date: r.idate, due: r.due, mra: r.mra
      }),
      f: { date: 't.trandate', q: ['t.tranid', ENT('t.entity')], status: 'BUILTIN.DF(t.status)',
        rep: 't.employee', client: 't.entity' }
    },

    payments: {
      sql: `
        SELECT t.id AS nsid, t.tranid AS id, NVL(${ENT('t.entity')}, '-') AS name,
          NVL((SELECT MAX(inv.tranid) FROM previoustransactionlink ptl JOIN transaction inv ON inv.id = ptl.previousdoc
                WHERE ptl.nextdoc = t.id), '-') AS invoice,
          NVL(BUILTIN.DF(t.status), '-') AS status, ABS(t.foreigntotal) AS amount,
          NVL(BUILTIN.DF(t.paymentmethod), '-') AS method, t.trandate AS pdate
        ${TX_FROM}
        WHERE t.type = 'CustPymt' AND ${TX_SUB} /*FILTERS*/
        ORDER BY t.trandate DESC, t.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, name: r.name, invoice: r.invoice, status: st(r.status),
        amount: Number(r.amount) || 0, method: r.method, date: r.pdate
      }),
      f: { date: 't.trandate', q: ['t.tranid', ENT('t.entity')], status: 'BUILTIN.DF(t.status)', client: 't.entity' }
    },

    endorsements: {
      sql: `
        SELECT r.id AS nsid, NVL(r.name, 'END-' || r.id) AS id,
          NVL(${TRAN('r.custrecord_itbs_ins_policy_no')}, '-') AS policy,
          NVL(c.altname, c.entityid) AS name,
          NVL(BUILTIN.DF(r.custrecord_itbs_endorsement_type), '-') AS kind,
          NVL(BUILTIN.DF(r.custrecord_itbs_endorsement_status), '-') AS status,
          r.custrecord_itbs_ins_diff_sum_insured AS delta, r.custrecord_itbs_ins_issue_date AS created
        FROM customrecord_itbs_ins_endorsement r
        JOIN customer c ON c.id = r.custrecord_itbs_ins_client_name
        WHERE r.isinactive = 'F' AND c.subsidiary = ${SUBSIDIARY} /*FILTERS*/
        ORDER BY r.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, policy: r.policy, name: r.name, kind: r.kind, status: r.status,
        delta: num(r.delta), created: r.created
      }),
      f: { date: 'r.created', q: ['r.name', 'c.altname', 'c.entityid', TRAN('r.custrecord_itbs_ins_policy_no')],
        status: 'BUILTIN.DF(r.custrecord_itbs_endorsement_status)', client: 'c.id', owner: 'r.owner' }
    },

    claims: {
      sql: `
        SELECT r.id AS nsid, NVL(r.name, 'CLM-' || r.id) AS id,
          NVL(${TRAN('r.custrecord_itbs_policy_number')}, '-') AS policy,
          NVL(c.altname, c.entityid) AS name,
          NVL(BUILTIN.DF(r.custrecord_itbs_type), '-') AS kind,
          NVL(BUILTIN.DF(r.custrecord268), '-') AS status,
          r.custrecord_itbs_ins_claim_amount_payable AS reserve,
          r.custrecord_itbs_occurance_date AS created, r.custrecord_itbs_etails_of_occurance AS notes
        FROM customrecord_itbs_claim_form_motor r
        JOIN customer c ON c.id = r.custrecord_itbs_name_of_insured
        WHERE r.isinactive = 'F' AND c.subsidiary = ${SUBSIDIARY} /*FILTERS*/
        ORDER BY r.id DESC`,
      shape: r => ({
        nsid: r.nsid, id: r.id, policy: r.policy, name: r.name, kind: r.kind, status: r.status,
        reserve: num(r.reserve), created: r.created, notes: r.notes || '-'
      }),
      f: { date: 'r.created', q: ['r.name', 'c.altname', 'c.entityid', TRAN('r.custrecord_itbs_policy_number')],
        status: 'BUILTIN.DF(r.custrecord268)', line: 'BUILTIN.DF(r.custrecord_itbs_type)', client: 'c.id', owner: 'r.owner' }
    }
  };

  /**
   * "Page N of size S" over an already-ordered query, without a COUNT(*):
   * fetch one row past the page and treat it as "there's a next page".
   */
  function paginate(innerSql, page, pageSize) {
    const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Number(pageSize) || DEFAULT_PAGE_SIZE));
    const pg = Math.max(1, Number(page) || 1);
    const hi = pg * size + 1;
    const lo = (pg - 1) * size;
    return 'SELECT * FROM (SELECT inner_q.*, ROWNUM rnum FROM (' + innerSql + ') inner_q ' +
      'WHERE ROWNUM <= ' + hi + ') WHERE rnum > ' + lo;
  }

  const isId = v => /^\d+$/.test(String(v === undefined || v === null ? '' : v));
  const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

  /** The sales rep a record answers to: its own rep, else its client's. */
  function repExpr(f) {
    const clientRep = f.client ? `(SELECT cs.salesrep FROM customer cs WHERE cs.id = ${f.client})` : null;
    if (f.rep && clientRep && f.rep !== 'c.salesrep') return `NVL(${f.rep}, ${clientRep})`;
    return f.rep || clientRep;
  }

  /** Who may see what (A7) - see portal_perms.scope. */
  function scopeWhere(def, perms, where, params) {
    if (!perms || perms.scope === 'all') return;
    const f = def.f;
    const rep = repExpr(f);
    const parts = [];
    if (perms.scope === 'team' && perms.departments && perms.departments.length) {
      const marks = perms.departments.map(() => '?').join(', ');
      if (rep) { parts.push(`${rep} IN (SELECT e.id FROM employee e WHERE e.department IN (${marks}))`); params.push.apply(params, perms.departments); }
      if (f.owner) { parts.push(`${f.owner} IN (SELECT e.id FROM employee e WHERE e.department IN (${marks}))`); params.push.apply(params, perms.departments); }
      // The user's own records always stay visible.
      if (rep) { parts.push(`${rep} = ?`); params.push(perms.userId); }
    } else {
      if (rep) { parts.push(`${rep} = ?`); params.push(perms.userId); }
      if (f.owner) { parts.push(`${f.owner} = ?`); params.push(perms.userId); }
    }
    where.push(parts.length ? '(' + parts.join(' OR ') + ')' : '1 = 0');
  }

  function buildFilters(def, flt, perms) {
    const where = [], params = [];
    const f = def.f, v = flt || {};
    const q = String(v.q || '').trim().toUpperCase().slice(0, 60);
    if (q && f.q && f.q.length) {
      where.push('(' + f.q.map(c => `UPPER(${c}) LIKE ?`).join(' OR ') + ')');
      f.q.forEach(() => params.push('%' + q + '%'));
    }
    if (f.date && isDay(v.from)) { where.push(`${f.date} >= TO_DATE(?, 'YYYY-MM-DD')`); params.push(String(v.from)); }
    if (f.date && isDay(v.to)) { where.push(`${f.date} < TO_DATE(?, 'YYYY-MM-DD') + 1`); params.push(String(v.to)); }
    if (f.close && isDay(v.closeFrom)) { where.push(`${f.close} >= TO_DATE(?, 'YYYY-MM-DD')`); params.push(String(v.closeFrom)); }
    if (f.close && isDay(v.closeTo)) { where.push(`${f.close} < TO_DATE(?, 'YYYY-MM-DD') + 1`); params.push(String(v.closeTo)); }
    if (v.status) {
      if (f.statusId && isId(v.status)) { where.push(`${f.statusId} = ?`); params.push(Number(v.status)); }
      else if (f.status) { where.push(`${f.status} = ?`); params.push(String(v.status).slice(0, 100)); }
    }
    if (v.stage && f.stage) { where.push(`${f.stage} = ?`); params.push(String(v.stage).slice(0, 100)); }
    // Risk assessments: the profile (shown as Policy Class) and the risk rating, by their text.
    if (v.profile && f.profile) { where.push(`${f.profile} = ?`); params.push(String(v.profile).slice(0, 100)); }
    if (v.risk && f.risk) { where.push(`${f.risk} = ?`); params.push(String(v.risk).slice(0, 100)); }
    [['rep', repExpr(f)], ['insurer', f.insurer], ['policyClass', f.policyClass], ['dept', f.dept]].forEach(([k, col]) => {
      if (col && isId(v[k])) { where.push(`${col} = ?`); params.push(Number(v[k])); }
    });
    if (f.line && (v.line === 'Motor' || v.line === 'Non-Motor')) { where.push(`${f.line} = ?`); params.push(v.line); }
    // Customers: Company or Individual (isperson).
    if (f.etype && (v.etype === 'Company' || v.etype === 'Individual')) { where.push(`${f.etype} = ?`); params.push(v.etype === 'Individual' ? 'T' : 'F'); }
    scopeWhere(def, perms, where, params);
    return { where: where.length ? 'AND ' + where.join(' AND ') : '', params };
  }

  /**
   * @param {string} resource one of the 13 portal lists
   * @param {number} [page] 1-based
   * @param {number} [pageSize]
   * @param {Object} [filters] see top of file
   * @param {Object} [perms] from portal_perms.forUser - limits to the user's scope
   * @returns {{rows: Array<Object>, hasMore: boolean}|null}
   */
  function listResource(resource, page, pageSize, filters, perms) {
    const def = RESOURCES[resource];
    if (!def) return null;
    const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Number(pageSize) || DEFAULT_PAGE_SIZE));
    try {
      const flt = buildFilters(def, filters, perms);
      const sql = def.sql.replace('/*FILTERS*/', flt.where);
      const rows = query.runSuiteQL({ query: paginate(sql, page, size), params: flt.params }).asMappedResults();
      return { rows: rows.slice(0, size).map(def.shape), hasMore: rows.length > size };
    } catch (err) {
      log.error({ title: 'portal_data.listResource failed: ' + resource, details: err });
      throw err;
    }
  }

  /**
   * One record by the id the portal shows (e.g. "POL/SIB/512"), within the
   * user's scope - so a record can't be opened by typing its address when
   * the list wouldn't show it.
   * @returns {Object|null} shaped like listResource rows (with nsid)
   */
  function getResource(resource, id, perms) {
    const def = RESOURCES[resource];
    if (!def || !id) return null;
    try {
      const flt = buildFilters(def, {}, perms);
      const rows = query.runSuiteQL({
        query: 'SELECT * FROM (' + def.sql.replace('/*FILTERS*/', flt.where) + ') one_q WHERE one_q.id = ?',
        params: flt.params.concat([String(id)])
      }).asMappedResults();
      return rows.length ? def.shape(rows[0]) : null;
    } catch (err) {
      log.error({ title: 'portal_data.getResource failed: ' + resource, details: err });
      throw err;
    }
  }

  /* ---------------- Filter option lists (A3) ---------------- */

  const OPTION_SQL = {
    // Employees have no altname in SuiteQL; entityid is the person's name.
    rep: "SELECT id, entityid AS name FROM employee WHERE issalesrep = 'T' AND isinactive = 'F' AND subsidiary = " + SUBSIDIARY + ' ORDER BY entityid',
    policyClass: "SELECT id, fullname AS name FROM classification WHERE isinactive = 'F' ORDER BY fullname",
    dept: "SELECT id, fullname AS name FROM department WHERE isinactive = 'F' ORDER BY fullname"
  };

  /** Statuses that actually occur on this list, and its insurers. */
  function distinctSql(def, expr, idExpr, group) {
    // Run the list's own FROM/WHERE (minus ordering) and take the distinct
    // values. Display values (BUILTIN.DF) need GROUP BY - SELECT DISTINCT
    // on them is refused by SuiteQL.
    const base = def.sql.replace('/*FILTERS*/', '').replace(/ORDER BY[\s\S]*$/, '');
    // The list's own FROM - not one inside a name/number sub-select.
    const fromAt = base.search(/\bFROM (transaction t|customer c|customrecord_\w+ r)\s/);
    if (group) return 'SELECT ' + expr + ' AS name ' + base.slice(fromAt) + ' GROUP BY ' + expr;
    return 'SELECT DISTINCT ' + (idExpr ? idExpr + ' AS id, ' : '') + expr + ' AS name ' + base.slice(fromAt);
  }

  function filterOptions(resource) {
    const def = RESOURCES[resource];
    if (!def) return null;
    const out = { status: [], stage: [], rep: [], insurer: [], policyClass: [], dept: [] };
    const run = (sql, params) => query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
    try {
      if (def.f.status) {
        out.status = run(distinctSql(def, def.f.status, null, true)).map(r => r.name).filter(Boolean).sort()
          .map(n => ({ id: n, name: st(n) }));
      }
    } catch (err) { log.error({ title: 'portal_data.filterOptions status failed: ' + resource, details: err }); }
    try {
      if (def.f.stage) {
        out.stage = run(distinctSql(def, def.f.stage, null, true)).map(r => r.name).filter(Boolean).sort()
          .map(n => ({ id: n, name: n }));
      }
    } catch (err) { log.error({ title: 'portal_data.filterOptions stage failed: ' + resource, details: err }); }
    ['profile', 'risk'].forEach(k => {
      if (!def.f[k]) return;
      try {
        out[k] = run(distinctSql(def, def.f[k], null, true)).map(r => r.name).filter(Boolean).sort().map(n => ({ id: n, name: n }));
      } catch (err) { log.error({ title: 'portal_data.filterOptions ' + k + ' failed: ' + resource, details: err }); }
    });
    try {
      if (def.f.insurer) {
        out.insurer = run(distinctSql(def, ENT(def.f.insurer), def.f.insurer))
          .filter(r => r.id && r.name).sort((a, b) => String(a.name).localeCompare(String(b.name)))
          .map(r => ({ id: String(r.id), name: r.name }));
      }
    } catch (err) { log.error({ title: 'portal_data.filterOptions insurer failed: ' + resource, details: err }); }
    ['rep', 'policyClass', 'dept'].forEach(k => {
      if (k === 'rep' ? !repExpr(def.f) : !def.f[k]) return;
      try {
        let sql = OPTION_SQL[k];
        // Policy class: only the classes used on this list. NetSuite's Class
        // list also holds accounting labels (Parking, N/A, Rental Warehouse...)
        // that are never a policy class, so offering them all just adds noise.
        if (k === 'policyClass') {
          try {
            const used = run("SELECT id, fullname AS name FROM classification WHERE id IN (" +
              distinctSql(def, def.f.policyClass) + ") ORDER BY fullname");
            if (used.length) { out[k] = used.map(r => ({ id: String(r.id), name: r.name })); return; }
          } catch (e) { log.error({ title: 'portal_data.filterOptions used classes failed: ' + resource, details: e }); }
          sql = OPTION_SQL[k];
        }
        out[k] = run(sql).map(r => ({ id: String(r.id), name: r.name }));
      }
      catch (err) { log.error({ title: 'portal_data.filterOptions ' + k + ' failed', details: err }); }
    });
    out.etype = def.f.etype ? [{ id: 'Company', name: 'Company' }, { id: 'Individual', name: 'Individual' }] : [];
    out.line = def.f.line ? [{ id: 'Motor', name: 'Motor' }, { id: 'Non-Motor', name: 'Non-Motor' }] : [];
    out.hasClose = !!def.f.close;
    return out;
  }

  /** Placing orders waiting on approval - the Approvals screen, no date limit. */
  function pendingApprovals(perms) {
    const def = RESOURCES.placing;
    const flt = buildFilters(def, {}, perms);
    const sql = def.sql.replace('/*FILTERS*/', "AND t.status = 'A' " + flt.where);
    return query.runSuiteQL({ query: paginate(sql, 1, MAX_PAGE_SIZE), params: flt.params })
      .asMappedResults().slice(0, MAX_PAGE_SIZE).map(def.shape);
  }

  /**
   * Pending risk assessments whose Next Approver is the user. Deliberately
   * not limited by record scope: being named approver is what grants sight.
   */
  function myRiskApprovals(perms) {
    if (!perms || !perms.approveCra || !perms.userId) return [];
    const def = RESOURCES.cra;
    const sql = def.sql.replace('/*FILTERS*/',
      "AND BUILTIN.DF(r.custrecord_itbs_ins_approval_status_risk) = 'Pending Approval' AND r.custrecord_itbs_ins_next_app_risk_ass = ?");
    return query.runSuiteQL({ query: paginate(sql, 1, MAX_PAGE_SIZE), params: [Number(perms.userId)] })
      .asMappedResults().slice(0, MAX_PAGE_SIZE).map(def.shape);
  }

  /** One queued assessment with its risk lines. */
  function riskReview(id, perms) {
    const row = myRiskApprovals(perms).filter(r => String(r.id) === String(id))[0];
    if (!row) throw new Error(id + ' is not waiting for your approval.');
    const rec = record.load({ type: 'customrecord_itbs_ins_risk_assessment', id: Number(row.nsid) });
    const sublistId = 'recmachcustrecord_itbs_ins_risk_assessmet_par';
    const lines = [];
    for (let line = 0; line < rec.getLineCount({ sublistId }); line++) {
      const text = f => rec.getSublistText({ sublistId, fieldId: f, line }) || '';
      const score = rec.getSublistValue({ sublistId, fieldId: 'custrecord_itbs_ins_risk_assmt_scoring', line });
      lines.push({
        risk: text('custrecord_itbs_ins_risk_assmnt_risks'),
        category: text('custrecord_itbs_ins_risk_assmnt_fsection'),
        score: score ? text('custrecord_itbs_ins_risk_assmt_scoring') : ''
      });
    }
    return Object.assign({}, row, {
      reviewType: rec.getText({ fieldId: 'custrecord_itbs_ins_risk_assmt_revw_type' }) || '-',
      lines
    });
  }

  return { myRiskApprovals, riskReview, listResource, getResource, filterOptions, pendingApprovals, RESOURCES, SUBSIDIARY };
});
