/**
 * Opportunity edit for the portal: the editable fields' current values
 * (as ids, for the dropdowns) and their option lists, and the save.
 * The opportunity is always looked up by its number here, never by an
 * internal id from the browser.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/log'], (query, record, log) => {

  // portal key -> opportunity field. kind drives conversion on save.
  const FIELDS = {
    status:      { id: 'entitystatus',                   kind: 'select', list: 'status' },
    probability: { id: 'probability',                    kind: 'percent' },
    expClose:    { id: 'expectedclosedate',              kind: 'date' },
    policyClass: { id: 'custbody_itbs_ins_policy_class', kind: 'select', list: 'policyClass' },
    dept:        { id: 'department',                     kind: 'select', list: 'dept' },
    location:    { id: 'location',                       kind: 'select', list: 'location' },
    cls:         { id: 'class',                          kind: 'select', list: 'cls' },
    rep:         { id: 'salesrep',                       kind: 'select', list: 'rep' },
    winLoss:     { id: 'winlossreason',                  kind: 'select', list: 'winLoss' }
  };

  const LISTS = {
    // Opportunity statuses are the PROSPECT/CUSTOMER entity statuses; each
    // carries its default probability, which the portal fills on change.
    status: "SELECT key AS id, name, probability FROM entitystatus WHERE inactive = 'F' AND entitytype IN ('PROSPECT', 'CUSTOMER') ORDER BY name",
    // Classification, as NetSuite's dropdowns show it for Safelane: only the classes and
    // locations mapped to the SIB subsidiary (14 classes; Port Louis and Phoenix).
    policyClass: "SELECT c.id, c.fullname AS name FROM classification c JOIN classificationsubsidiarymap m ON m.classification = c.id WHERE m.subsidiary = 11 AND c.isinactive = 'F' ORDER BY c.fullname",
    cls: "SELECT c.id, c.fullname AS name FROM classification c JOIN classificationsubsidiarymap m ON m.classification = c.id WHERE m.subsidiary = 11 AND c.isinactive = 'F' ORDER BY c.fullname",
    dept: "SELECT id, fullname AS name FROM department WHERE isinactive = 'F' ORDER BY fullname",
    location: "SELECT l.id, l.fullname AS name FROM location l JOIN locationsubsidiarymap m ON m.location = l.id WHERE m.subsidiary = 11 AND l.isinactive = 'F' ORDER BY l.fullname",
    // dept: the rep's own department, which the New opportunity form fills in from the rep.
    rep: "SELECT id, entityid AS name, department AS dept FROM employee WHERE issalesrep = 'T' AND isinactive = 'F' ORDER BY entityid",
    winLoss: "SELECT id, name FROM winlossreason WHERE isinactive = 'F' ORDER BY name"
  };

  function run(sql, params) {
    return query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  }

  function findOpportunity(tranid) {
    const rows = run(
      "SELECT id, entitystatus, probability, TO_CHAR(expectedclosedate, 'YYYY-MM-DD') AS expclose," +
      ' custbody_itbs_ins_policy_class AS policyclass, department, location, class AS cls, subsidiary, salesrep, winlossreason,' +
      ' custbody_itbs_ins_type_motor_non_motor AS instype' +
      ' FROM opportunity WHERE tranid = ?', [String(tranid)]);
    return rows.length ? rows[0] : null;
  }

  const str = v => (v === null || v === undefined ? '' : String(v));

  /**
   * Enhancement ENH-039: a lost Motor opportunity must say why it was lost.
   * "Lost" is any status named like 07-Closed Lost or 09-Lost Customer.
   */
  function requireLostReason(isMotor, statusId, winLossId) {
    if (!isMotor || !statusId || winLossId) return;
    const st = run('SELECT name FROM entitystatus WHERE key = ?', [Number(statusId)]);
    if (st.length && /lost/i.test(String(st[0].name))) {
      throw new Error('Please choose a Win/Loss Reason: a lost Motor opportunity must say why it was lost.');
    }
  }

  function editData(tranid) {
    const o = findOpportunity(tranid);
    if (!o) throw new Error('Opportunity ' + tranid + ' was not found.');
    const lists = {};
    Object.keys(LISTS).forEach(k => {
      try {
        lists[k] = run(LISTS[k]).map(r => {
          const opt = { id: String(r.id), name: r.name };
          if (r.probability !== undefined && r.probability !== null) opt.probability = String(r.probability);
          return opt;
        });
      } catch (err) {
        log.error({ title: 'portal_opportunity list failed: ' + k, details: err });
        lists[k] = [];
      }
    });
    return {
      values: {
        status: str(o.entitystatus),
        probability: o.probability === null || o.probability === undefined ? '' : String(Math.round(Number(o.probability) * 1000) / 10),
        expClose: str(o.expclose),
        policyClass: str(o.policyclass),
        dept: str(o.department),
        location: str(o.location),
        cls: str(o.cls),
        subsidiary: str(o.subsidiary),
        rep: str(o.salesrep),
        winLoss: str(o.winlossreason)
      },
      lists: lists
    };
  }

  function convert(f, v) {
    if (v === null || v === undefined || v === '') return null;
    if (f.kind === 'percent') {
      const n = Number(String(v).replace('%', ''));
      if (isNaN(n) || n < 0 || n > 100) throw new Error('Probability must be between 0 and 100.');
      return n;
    }
    if (f.kind === 'date') {
      const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) throw new Error('"' + v + '" is not a date.');
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    return String(v);
  }

  function update(tranid, values) {
    const o = findOpportunity(tranid);
    if (!o) throw new Error('Opportunity ' + tranid + ' was not found.');
    if (!values || !values.status) throw new Error('Status is required.');
    if (!values.expClose) throw new Error('Expected close is required.');
    // Classification: Class and Location are mandatory on NetSuite's SIB opportunity forms.
    if ('cls' in values && !idOf(values.cls)) throw new Error('Class is required.');
    if ('location' in values && !idOf(values.location)) throw new Error('Location is required.');
    requireLostReason(String(o.instype) === '1', idOf(values.status), idOf('winLoss' in values ? values.winLoss : o.winlossreason));
    const rec = record.load({ type: record.Type.OPPORTUNITY, id: o.id });
    Object.keys(FIELDS).forEach(k => {
      if (!(k in values)) return;
      const v = convert(FIELDS[k], values[k]);
      if (v !== null) { if (FIELDS[k].id === 'salesrep') trySet(rec, 'salesrep', v); else rec.setValue({ fieldId: FIELDS[k].id, value: v }); }
    });
    rec.save({ ignoreMandatoryFields: false });
    return { id: o.id };
  }

  /* ---------------- Quotation (estimate) edit ---------------- */

  // portal key -> estimate field: the header fields the quotation page edits.
  const QUOTE_FIELDS = {
    status:      { id: 'entitystatus',                   kind: 'select', list: 'status' },
    expires:     { id: 'duedate',                        kind: 'date' },
    probability: { id: 'probability',                    kind: 'percent' },
    rep:         { id: 'salesrep',                       kind: 'select', list: 'rep' },
    policyClass: { id: 'custbody_itbs_ins_policy_class', kind: 'select', list: 'policyClass' },
    dept:        { id: 'department',                     kind: 'select', list: 'dept' },
    location:    { id: 'location',                       kind: 'select', list: 'location' },
    memo:        { id: 'memo',                           kind: 'text' }
  };

  function quoteEditData(nsid) {
    const rec = record.load({ type: record.Type.ESTIMATE, id: Number(nsid) });
    const values = {};
    Object.keys(QUOTE_FIELDS).forEach(k => {
      const f = QUOTE_FIELDS[k];
      let v; try { v = rec.getValue({ fieldId: f.id }); } catch (e) { v = ''; }
      if (f.kind === 'date') values[k] = v instanceof Date ? v.getFullYear() + '-' + ('0' + (v.getMonth() + 1)).slice(-2) + '-' + ('0' + v.getDate()).slice(-2) : '';
      else if (f.kind === 'percent') values[k] = v === '' || v === null || v === undefined ? '' : String(Number(v));
      else values[k] = str(v);
    });
    const lists = {};
    ['status', 'rep', 'policyClass', 'dept', 'location'].forEach(k => {
      try { lists[k] = run(LISTS[k]).map(r => ({ id: String(r.id), name: r.name, probability: r.probability === undefined || r.probability === null ? undefined : String(r.probability) })); }
      catch (err) { log.error({ title: 'portal_opportunity quote list failed: ' + k, details: err }); lists[k] = []; }
    });
    // Keep the current rep in the list even when NetSuite has them inactive.
    if (values.rep && !lists.rep.some(o => o.id === values.rep)) {
      let nm = ''; try { nm = rec.getText({ fieldId: 'salesrep' }); } catch (e) { nm = ''; }
      lists.rep.push({ id: values.rep, name: nm || ('Employee ' + values.rep) });
    }
    // The item lines, keyed by NetSuite's line id so a save changes them in place.
    const lines = [];
    const n = rec.getLineCount({ sublistId: 'item' });
    for (let i = 0; i < n; i++) {
      const g = f => { try { return rec.getSublistValue({ sublistId: 'item', fieldId: f, line: i }); } catch (e) { return ''; } };
      const t = f => { try { return str(rec.getSublistText({ sublistId: 'item', fieldId: f, line: i })); } catch (e) { return ''; } };
      lines.push({ key: str(g('line')), itemId: str(g('item')), item: t('item'), description: str(g('description')),
        qty: str(g('quantity')), rate: str(g('rate')), amount: str(g('amount')), tax: str(g('taxcode')), related: t('custcol_itbs_related_item') });
    }
    return { values, lists, lines };
  }

  /**
   * A quotation's item lines from the edit screen: lines kept are changed where they are (their
   * other NetSuite columns stay), lines removed are deleted, new ones are added. Dynamic record.
   */
  function applyQuoteLines(rec, lines) {
    const cleaned = (lines || []).filter(l => idOf(l.itemId));
    if (!cleaned.length) throw new Error('A quotation needs at least one item.');
    cleaned.forEach((l, i) => {
      if (String(l.itemId) !== '-2' && !idOf(l.taxCode)) throw new Error('Line ' + (i + 1) + ': Tax Code is required.');
    });
    const keep = {};
    cleaned.forEach(l => { if (l.key) keep[String(l.key)] = l; });
    // Remove the lines that are gone (from the bottom, so indexes stay right).
    for (let i = rec.getLineCount({ sublistId: 'item' }) - 1; i >= 0; i--) {
      const key = str(rec.getSublistValue({ sublistId: 'item', fieldId: 'line', line: i }));
      if (!keep[key]) rec.removeLine({ sublistId: 'item', line: i });
    }
    const fill = (l, isNew, label) => {
      if (String(l.itemId) === '-2') {   // NetSuite's Subtotal line
        if (isNew) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: -2 });
        return;
      }
      const cur = str(rec.getCurrentSublistValue({ sublistId: 'item', fieldId: 'item' }));
      if (isNew || cur !== String(l.itemId)) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: Number(l.itemId) });
      const qty = num(l.qty), rate = num(l.rate), amount = num(l.amount);
      if (qty !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: qty });
      rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'description', value: str(l.description).slice(0, 999) });
      if (rate !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: rate });
      if (amount !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: amount });
      rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode', value: Number(l.taxCode) });
    };
    // Change the kept lines in place.
    for (let i = 0; i < rec.getLineCount({ sublistId: 'item' }); i++) {
      const key = str(rec.getSublistValue({ sublistId: 'item', fieldId: 'line', line: i }));
      const l = keep[key];
      if (!l) continue;
      rec.selectLine({ sublistId: 'item', line: i });
      try { fill(l, false); rec.commitLine({ sublistId: 'item' }); }
      catch (err) { throw new Error('Line ' + (cleaned.indexOf(l) + 1) + ': ' + (err.message || err)); }
    }
    // Add the new ones.
    cleaned.filter(l => !l.key).forEach(l => {
      rec.selectNewLine({ sublistId: 'item' });
      try { fill(l, true); rec.commitLine({ sublistId: 'item' }); }
      catch (err) { throw new Error('Line ' + (cleaned.indexOf(l) + 1) + ': ' + (err.message || err)); }
    });
  }

  /** Set a field NetSuite may refuse (e.g. an inactive sales rep); skip it instead of failing. */
  function trySet(rec, fieldId, value) {
    if (value === null || value === undefined || value === '') return;
    try { rec.setValue({ fieldId: fieldId, value: value }); }
    catch (err) { log.audit({ title: 'portal_opportunity: ' + fieldId + ' ' + value + ' not accepted, left empty', details: err.message || String(err) }); }
  }

  function quoteUpdate(nsid, values) {
    if (!values || !values.status) throw new Error('Stage is required.');
    // Dynamic, so changed item lines get NetSuite's sourcing (tax rate, Related Item) as on the form.
    const rec = record.load({ type: record.Type.ESTIMATE, id: Number(nsid), isDynamic: true });
    Object.keys(QUOTE_FIELDS).forEach(k => {
      if (!(k in values)) return;
      const f = QUOTE_FIELDS[k];
      if (f.kind === 'text') { rec.setValue({ fieldId: f.id, value: String(values[k] || '').slice(0, 999) }); return; }
      const v = convert(f, values[k]);
      if (v !== null) { if (k === 'rep') trySet(rec, f.id, v); else rec.setValue({ fieldId: f.id, value: v }); }
    });
    if (Array.isArray(values.lines)) applyQuoteLines(rec, values.lines);   // sent only when the items were changed
    rec.save({ ignoreMandatoryFields: false });
    return { id: Number(nsid) };
  }

  /** Option lists for the opportunity list's filter bar (same lists as the edit dropdowns). */
  function filterOptions() {
    const out = {};
    ['status', 'rep', 'dept', 'policyClass'].forEach(k => {
      try { out[k] = run(LISTS[k]).map(r => ({ id: String(r.id), name: r.name })); }
      catch (err) { log.error({ title: 'portal_opportunity filter list failed: ' + k, details: err }); out[k] = []; }
    });
    return out;
  }

  // Safelane Insurance Brokers Ltd. Items are shared across the account's
  // companies, so the picker lists only the ones mapped to this subsidiary.
  const SIB_SUBSIDIARY = 11;

  /**
   * Sales items for the opportunity's Line items: items available to SIB,
   * leaving out purchase-side (" - AP"), expense, payment and inactive items.
   * Price is the base price level, when one is set.
   */
  function itemOptions() {
    // An item's tax schedule is named after the VAT code NetSuite puts on its
    // line ("1.2 - Zero-Rated Supplies" -> tax code "1.2 - ..."), so match on
    // that leading number to give each item its default tax code.
    const codeByPrefix = {};
    try {
      run('SELECT id, itemid FROM salestaxitem WHERE id IN (' + SALES_TAX_CODES.join(', ') + ')')
        .forEach(t => { codeByPrefix[String(t.itemid).split(' ')[0]] = String(t.id); });
    } catch (err) { log.error({ title: 'portal_opportunity tax codes failed', details: err }); }
    // As NetSuite's Item dropdown for Safelane: items mapped to SIB, plus items a parent company shares
    // with its subsidiaries ("Include children", e.g. ABC Group's TDS-MU discounts); no purchase-only
    // items (" - AP", subtype Purchase) or expense items, which NetSuite rejects on a sales transaction.
    const anc = ancestorsOf(SIB_SUBSIDIARY);
    const rows = run(
      'SELECT i.id, i.itemid AS code, i.displayname AS name, i.itemtype AS type, i.description, BUILTIN.DF(i.taxschedule) AS schedule, BUILTIN.DF(i.saleunit) AS units,' +
      ' i.custitem_itbs_related_item AS relid, BUILTIN.DF(i.custitem_itbs_related_item) AS related,' +   // the AP item NetSuite puts in the line's Related Item
      ' (SELECT MAX(p.price) FROM itemprice p WHERE p.item = i.id AND p.pricelevel = 1) AS price' +
      ' FROM item i' +
      " WHERE i.isinactive = 'F'" +
      ' AND (EXISTS (SELECT 1 FROM itemsubsidiarymap m WHERE m.item = i.id AND m.subsidiary = ?)' +
      (anc.length ? " OR (i.includechildren = 'T' AND EXISTS (SELECT 1 FROM itemsubsidiarymap m2 WHERE m2.item = i.id AND m2.subsidiary IN (" + anc.join(', ') + ')))' : '') + ')' +
      " AND i.itemtype NOT IN ('Expense') AND i.itemid NOT LIKE '% - AP'" +
      " AND NVL(i.subtype, 'Sale') <> 'Purchase'" +
      ' ORDER BY UPPER(i.itemid)',
      [SIB_SUBSIDIARY]
    ).map(r => ({
      id: String(r.id), code: r.code, name: r.name || r.code, type: r.type,
      description: r.description || '', units: r.units || '', related: r.related || '', price: r.price === null || r.price === undefined ? '' : Number(r.price),
      taxCode: r.schedule ? (codeByPrefix[String(r.schedule).split(' ')[0]] || '') : '',
      relatedItemId: r.relid ? String(r.relid) : '', relatedItem: r.related || ''   // spec slips save it on the line
    }));
    // NetSuite's built-in Subtotal line (internal id -2), listed among the items as NetSuite does.
    rows.push({ id: '-2', code: 'Subtotal', name: 'Subtotal', type: 'Subtotal', description: '', units: '', price: '', taxCode: '' });
    return rows.sort((a, b) => String(a.code).toUpperCase() < String(b.code).toUpperCase() ? -1 : String(a.code).toUpperCase() > String(b.code).toUpperCase() ? 1 : 0);
  }

  /** The parent companies of a subsidiary, nearest first (ABC Group for Safelane). */
  function ancestorsOf(sub) {
    const out = [];
    try {
      let cur = sub;
      for (let k = 0; k < 6; k++) {
        const r = run('SELECT parent FROM subsidiary WHERE id = ?', [cur])[0];
        if (!r || !r.parent) break;
        out.push(Number(r.parent)); cur = Number(r.parent);
      }
    } catch (err) {
      log.error({ title: 'portal_opportunity.ancestorsOf failed', details: err });
    }
    return out.length ? out : [1];   // ABC Group, Safelane's parent, if the subsidiary table can't be read
  }

  /* ---------------- New opportunity ---------------- */

  // Custom forms SIB opportunities use, by Type (and Fleet for Motor).
  const FORMS = { nonMotor: 311, motor: 312, fleet: 313 };
  // custbody_itbs_ins_type_motor_non_motor list values.
  const TYPE_VALUE = { 'Motor': 1, 'Non-Motor': 2 };
  // Mauritius VAT codes used on sales: 1.1-1.4 zero-rated/taxable, 3 exempt, 90 outside scope.
  const SALES_TAX_CODES = [11, 12, 13, 14, 16, 33];

  const CREATE_LISTS = {
    status: LISTS.status,
    policyClass: LISTS.policyClass,
    cls: LISTS.cls,
    dept: LISTS.dept,
    location: LISTS.location,
    rep: LISTS.rep,
    currency: "SELECT id, name FROM currency WHERE isinactive = 'F' ORDER BY name",
    winLoss: "SELECT id, name FROM winlossreason WHERE isinactive = 'F' ORDER BY name",
    taxCode: 'SELECT id, itemid AS name, rate FROM salestaxitem WHERE id IN (' + SALES_TAX_CODES.join(', ') + ') ORDER BY itemid'
  };

  /** Option lists for the New opportunity form's dropdowns. */
  function createOptions() {
    const out = {
      subsidiary: [{ id: String(SIB_SUBSIDIARY), name: 'Safelane Insurance Brokers Ltd' }],
      forecastType: [{ id: '0', name: 'Omitted' }, { id: '1', name: 'Worst Case' }, { id: '2', name: 'Most Likely' }, { id: '3', name: 'Upside' }]
    };
    Object.keys(CREATE_LISTS).forEach(k => {
      try {
        out[k] = run(CREATE_LISTS[k]).map(r => {
          const opt = { id: String(r.id), name: r.name };
          // entitystatus.probability is already a whole percentage (03-Proposal = 50).
          if (r.probability !== undefined && r.probability !== null) opt.probability = String(r.probability);
          if (r.rate !== undefined && r.rate !== null) opt.rate = Number(r.rate);
          if (r.dept !== undefined && r.dept !== null && r.dept !== '') opt.dept = String(r.dept);
          return opt;
        });
      } catch (err) {
        log.error({ title: 'portal_opportunity create list failed: ' + k, details: err });
        out[k] = [];
      }
    });
    return out;
  }

  /** Leads, prospects and customers of SIB matching the typed text (first 20). */
  function searchEntities(q) {
    const text = String(q || '').trim().toUpperCase();
    if (text.length < 2) return [];
    const like = '%' + text + '%';
    return run(
      'SELECT * FROM (SELECT c.id, c.entityid AS code, c.altname AS name, BUILTIN.DF(c.entitystatus) AS stage, re.id AS salesrep, BUILTIN.DF(c.salesrep) AS repname, re.department AS repdept, c.currency' +
      " FROM customer c LEFT JOIN employee re ON re.id = c.salesrep AND re.issalesrep = \'T\' AND re.isinactive = \'F\' WHERE c.subsidiary = ? AND c.isinactive = 'F'" +
      ' AND (UPPER(c.entityid) LIKE ? OR UPPER(c.altname) LIKE ?) ORDER BY c.altname) WHERE ROWNUM <= 20',
      [SIB_SUBSIDIARY, like, like]
    ).map(r => ({ id: String(r.id), code: r.code, name: r.name || r.code, stage: r.stage || '',
      // NetSuite fills these on the opportunity when the customer is chosen.
      rep: r.salesrep ? String(r.salesrep) : '', repName: r.repname || '', repDept: r.repdept ? String(r.repdept) : '', currency: r.currency ? String(r.currency) : '' }));
  }

  /**
   * Every active SIB lead, prospect and customer, for the Lead/Prospect
   * dropdown on the New opportunity form (NetSuite lists the same set).
   * Read in pages so the list is never cut short.
   */
  function listEntities() {
    const out = [];
    const paged = query.runSuiteQLPaged({
      query: 'SELECT c.id, c.entityid AS code, c.altname AS name, BUILTIN.DF(c.entitystatus) AS stage, re.id AS salesrep, BUILTIN.DF(c.salesrep) AS repname, re.department AS repdept, c.currency' +
        " FROM customer c LEFT JOIN employee re ON re.id = c.salesrep AND re.issalesrep = \'T\' AND re.isinactive = \'F\' WHERE c.subsidiary = ? AND c.isinactive = 'F' ORDER BY UPPER(NVL(c.altname, c.entityid))",
      params: [SIB_SUBSIDIARY],
      pageSize: 1000
    });
    paged.pageRanges.forEach(range => {
      paged.fetch({ index: range.index }).data.asMappedResults().forEach(r => {
        out.push({ id: String(r.id), code: r.code || '', name: r.name || r.code || '', stage: r.stage || '',
          // NetSuite fills the rep even when that employee is inactive, so
          // the name comes along for a rep missing from the Sales Rep list.
          rep: r.salesrep ? String(r.salesrep) : '', repName: r.repname || '', repDept: r.repdept ? String(r.repdept) : '', currency: r.currency ? String(r.currency) : '' });
      });
    });
    return out;
  }

  // A number from typed text ("47,308.00", "50%"); null when blank or not a number.
  const num = v => {
    const t = String(v === null || v === undefined ? '' : v).replace(/[^0-9.\-]/g, '');
    if (t === '' || t === '-' || t === '.') return null;
    const n = Number(t);
    return isNaN(n) ? null : n;
  };
  const idOf = v => (v === null || v === undefined || v === '' ? null : String(v));

  /**
   * Create an opportunity from the portal's New opportunity form.
   * v holds internal ids for list fields; lines are {itemId, qty, rate,
   * amount, description, taxCode}. Required fields are checked here as
   * well as in the browser. Returns the new id and number.
   */
  function create(v, lines) {
    v = v || {};
    const type = v.type === 'Non-Motor' ? 'Non-Motor' : 'Motor';
    const fleet = type === 'Motor' && (v.fleet === true || v.fleet === 'T' || v.fleet === 'true');
    const missing = [];
    if (!idOf(v.entity)) missing.push('Lead/Prospect');
    if (!idOf(v.policyClass)) missing.push('Policy Class');
    if (type === 'Motor' && !idOf(v.dept)) missing.push('Department');
    if (!idOf(v.status)) missing.push('Status');
    if (!v.expClose) missing.push('Expected Close');
    // Classification: Subsidiary, Class and Location are mandatory on NetSuite's SIB opportunity forms.
    // The form sends the id as text ("11"): compare it as a number.
    if (v.subsidiary && Number(v.subsidiary) !== SIB_SUBSIDIARY) throw new Error('Subsidiary must be Safelane Insurance Brokers Ltd.');
    if (!idOf(v.cls) && !idOf(v.policyClass)) missing.push('Class');
    if (!idOf(v.location)) missing.push('Location');
    if (missing.length) throw new Error('Please fill in: ' + missing.join(', ') + '.');
    requireLostReason(type === 'Motor', idOf(v.status), idOf(v.winLoss));

    const rec = record.create({
      type: record.Type.OPPORTUNITY,
      isDynamic: true,
      defaultValues: { customform: type === 'Non-Motor' ? FORMS.nonMotor : (fleet ? FORMS.fleet : FORMS.motor) }
    });
    const set = (fieldId, value) => { if (value !== null && value !== undefined && value !== '') rec.setValue({ fieldId: fieldId, value: value }); };

    // Customer first: it sources subsidiary and currency, which the rest depend on.
    set('entity', idOf(v.entity));
    set('subsidiary', SIB_SUBSIDIARY);
    set('custbody_itbs_ins_type_motor_non_motor', TYPE_VALUE[type]);
    if (type === 'Motor') rec.setValue({ fieldId: 'custbody_itbs_ins_fleet', value: fleet });
    try { set('custbody_itbs_ins_policy_class', idOf(v.policyClass)); }
    catch (err) {
      // The Motor form only takes the Motor policy class; Non-Motor takes the others.
      throw new Error('Policy Class "' + (v.policyClassName || idOf(v.policyClass)) + '" can\'t be used on a ' + type + ' opportunity. ' +
        (type === 'Motor' ? 'Choose Motor, or change Type to Non-Motor.' : 'Choose a non-motor class, or change Type to Motor.'));
    }
    set('entitystatus', idOf(v.status));
    if (String(v.probability === undefined || v.probability === null ? '' : v.probability).trim() !== '') {
      const p = num(v.probability);
      if (p === null || p < 0 || p > 100) throw new Error('Probability must be between 0 and 100.');
      set('probability', p);
    }
    set('expectedclosedate', convert({ kind: 'date' }, v.expClose));
    set('winlossreason', idOf(v.winLoss));
    // NetSuite only takes an active sales rep here; a customer's rep who isn't one
    // (or is inactive) is left out, as NetSuite's own form does, rather than failing the save.
    trySet(rec, 'salesrep', idOf(v.rep));
    set('memo', v.details ? String(v.details).slice(0, 999) : '');
    set('department', idOf(v.dept));
    // Class follows Policy Class unless set separately, as on SIB's own opportunities.
    set('class', idOf(v.cls) || idOf(v.policyClass));
    set('location', idOf(v.location));
    set('currency', idOf(v.currency));
    if (num(v.exchangeRate) !== null) set('exchangerate', num(v.exchangeRate));
    set('forecasttype', idOf(v.forecastType));

    (lines || []).forEach((l, i) => {
      if (!idOf(l.itemId)) return;
      rec.selectNewLine({ sublistId: 'item' });
      if (String(l.itemId) === '-2') {   // NetSuite's Subtotal line: no quantity, rate or tax
        rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: -2 });
        try { rec.commitLine({ sublistId: 'item' }); } catch (err) { throw new Error('Line ' + (i + 1) + ': ' + (err.message || err)); }
        return;
      }
      rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'item', value: idOf(l.itemId) });
      if (num(l.qty) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'quantity', value: num(l.qty) });
      if (l.description) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'description', value: String(l.description).slice(0, 999) });
      if (num(l.rate) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'rate', value: num(l.rate) });
      if (num(l.amount) !== null) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'amount', value: num(l.amount) });
      if (idOf(l.taxCode)) rec.setCurrentSublistValue({ sublistId: 'item', fieldId: 'taxcode', value: idOf(l.taxCode) });
      try { rec.commitLine({ sublistId: 'item' }); }
      catch (err) { throw new Error('Line ' + (i + 1) + ': ' + (err.message || err)); }
    });

    // Projected totals after the lines, so NetSuite's own line total does not overwrite them.
    if (num(v.projectedTotal) !== null) set('projectedtotal', num(v.projectedTotal));
    if (num(v.rangeLow) !== null) set('rangelow', num(v.rangeLow));
    if (num(v.rangeHigh) !== null) set('rangehigh', num(v.rangeHigh));

    // Vehicle Insured is added from the opportunity afterwards, so its
    // mandatory link field cannot be filled yet; the fields the form needs
    // were checked above.
    const id = rec.save({ enableSourcing: true, ignoreMandatoryFields: true });
    const row = run('SELECT tranid FROM transaction WHERE id = ?', [id])[0] || {};
    return { id: String(id), tranid: row.tranid || String(id) };
  }

  return { editData, update, filterOptions, itemOptions, createOptions, searchEntities, listEntities, create, quoteEditData, quoteUpdate };
});
