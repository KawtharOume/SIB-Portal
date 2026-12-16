/**
 * Vehicle Insured for the portal - created from a Motor opportunity.
 *
 *  prefill(oppTranId)   the opportunity's known values, mapped onto the
 *                       Vehicle Insured fields, plus the dropdown options
 *  options(list, parent) models for a make / variants for a model
 *  create(oppTranId, values, user)  saves a new customrecord_itbs_ins_vehicles
 *  listForOpportunity(oppTranId)   the vehicles already linked to it
 *
 * The opportunity and its customer are always resolved here from the
 * opportunity number - never taken from the browser - so a vehicle can't
 * be attached to a record the request didn't name.
 *
 * Pre-fill order (later wins):
 *   1. the Vehicle Insured already linked on the opportunity
 *      (custbody_itbs_ins_opportunity_vehicle), if any - copied as a template
 *   2. the opportunity's own fields (vehicle number, RTO, sum insured,
 *      excess, policy type, horsepower)
 *   3. opportunity + customer (always)
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/record', 'N/render', 'N/log', './constants'], (query, record, render, log, C) => {

  const V = C.VEHICLE;
  const HP = V.HORSEPOWER;
  const hasHorsepower = () => !!(HP.OPP_FIELD && HP.VEH_FIELD);

  // key used by the portal -> Vehicle Insured field. kind drives value
  // conversion on save; list names the option source for selects.
  const FIELDS = {
    reg:         { id: 'custrecord_itbs_ins_pol_veh_reg_num',     kind: 'text' },
    opportunity: { id: 'custrecord_itbs_ins_vehicle_opportunity', kind: 'select' },
    insuredName: { id: 'custrecord_ins_vehicle_insured',          kind: 'text' }, // labelled "Insured Name" on the form
    sumInsured:  { id: 'custrecord_itbs_ins_veh_sum_insured',     kind: 'currency' },
    customer:    { id: 'custrecord_itbs_customer',                kind: 'select' },
    chassis:     { id: 'custrecord_itbs_ins_veh_ins_chassis_num', kind: 'text' },
    fleet:       { id: 'custrecord_itbs_ins_veh_in_fleet',        kind: 'select', list: 'fleet' },
    excess:      { id: 'custrecord_itbs_ins_veh_excess',          kind: 'currency' },
    vclass:      { id: 'custrecord_itbs_ins_vehicle_class',       kind: 'select', list: 'vclass' },
    body:        { id: 'custrecord_itbs_ins_veh_ins_class',       kind: 'select', list: 'body' },
    seats:       { id: 'custrecord_itbs_ins_veh_ins_seat_capcity', kind: 'int' },
    regDate:     { id: 'custrecord_itbs_ins_veh_ins_reg_date',    kind: 'date' },
    ptype:       { id: 'custrecord_itbs_ins_veh_policy_type_covr', kind: 'select', list: 'ptype' },
    rto:         { id: 'custrecord_itbs_ins_vehicle_rto',         kind: 'text' },
    pcc:         { id: 'custrecord_itbs_ins_veh_ins_pcc',         kind: 'int' },
    fuel:        { id: 'custrecord_itbs_ins_veh_ins_fuel',        kind: 'select', list: 'fuel' },
    make:        { id: 'custrecord_itbs_ins_pol_vehicle_make',    kind: 'select', list: 'make' },
    cc:          { id: 'custrecord_itbs_ins_pol_vehicle_cc',      kind: 'text' },
    students:    { id: 'custrecord_itbs_ins_vehicle_student_num', kind: 'int' },
    colour:      { id: 'custrecord_itbs_ins_vehicle_colour',      kind: 'text' },
    model:       { id: 'custrecord_itbs_ins_pol_vehicle_model',   kind: 'select', list: 'model' },
    year:        { id: 'custrecord_itbs_ins_pol_veh_year',        kind: 'text' },
    engine:      { id: 'custrecord_itbs_ins_veh_ins_eng_number',  kind: 'text' },
    remarks:     { id: 'custrecord_itbs_ins_veh_ins_remarks',     kind: 'text' },
    variant:     { id: 'custrecord_itbs_ins_pol_veh_variant',     kind: 'select', list: 'variant' },
    month:       { id: 'custrecord_itbs_ins_veh_mon_manf',        kind: 'select', list: 'month' },
    trailer:     { id: 'custrecord_itbs_ins_vehicle_trailer_att', kind: 'select', list: 'trailer' },
    gvw:         { id: 'custrecord_itbs_ins_veh_ins_dvw',         kind: 'int' }
  };
  if (hasHorsepower()) FIELDS.horsepower = { id: HP.VEH_FIELD, kind: 'text' };

  // Required to save (record-level mandatory fields + those the NetSuite
  // form marks with *).
  const REQUIRED = ['reg', 'opportunity', 'sumInsured', 'customer', 'chassis', 'vclass', 'body',
    'ptype', 'make', 'cc', 'model', 'year'];

  // Flat option lists: table + optional extra columns the UI uses to
  // fill dependent fields (vehicle class -> policy type / RTO code).
  const LISTS = {
    vclass:  { table: 'customrecord_itbs_ins_vehicle_class',
               extra: 'custrecord_itbs_ins_vehicle_policy_type AS ptype, custrecord_itbs_ins_vehicle_rto_code AS rto' },
    ptype:   { table: 'customrecord_itbs_ins_policy_type' },
    body:    { table: 'customrecord_itbs_vehicle_cat' },
    make:    { table: 'customrecord_itbs_ins_vehicle_make' },
    fuel:    { table: 'customlist_itbs_ins_vehicle_fuel_type' },
    month:   { table: 'customlist_itbs_ins_month', order: 'id' },
    trailer: { table: 'customlist_itbs_yes_no' },
    fleet:   { table: 'customrecord_itbs_ins_fleet' }
  };

  // Dependent lists: models by make, variants by model.
  const CHILD_LISTS = {
    model:   { table: 'customrecord_itbs_ins_vehicle_model', parent: 'custrecord_itbs_ins_vehicle_make_model',
               extra: 'custrecord_itbs_ins_vehicle_model_class AS body' },
    variant: { table: 'customrecord_itbs_ins_vehicle_variant', parent: 'custrecord_itbs_ins_vehicle_model',
               extra: 'custrecord_itbs_ins_veh_cubic_capacity AS cc, custrecord_itbs_ins_veh_seating_capy AS seats' }
  };

  const MAX_OPTIONS = 1000;

  function run(sql, params) {
    return query.runSuiteQL({ query: sql, params: params || [] }).asMappedResults();
  }

  function shapeOption(r) {
    const o = { id: String(r.id), name: r.name };
    if (r.ptype !== undefined && r.ptype !== null) o.ptype = String(r.ptype);
    if (r.rto) o.rto = r.rto;
    if (r.body !== undefined && r.body !== null) o.body = String(r.body);
    if (r.cc) o.cc = String(r.cc);
    if (r.seats !== undefined && r.seats !== null) o.seats = String(r.seats);
    return o;
  }

  /** One flat list; a list the role can't read comes back empty, not as an error. */
  function loadList(key) {
    const def = LISTS[key];
    try {
      const sql = 'SELECT id, name' + (def.extra ? ', ' + def.extra : '') +
        ' FROM ' + def.table + " WHERE isinactive = 'F' AND ROWNUM <= " + MAX_OPTIONS +
        ' ORDER BY ' + (def.order || 'name');
      return run(sql).map(shapeOption);
    } catch (err) {
      log.error({ title: 'portal_vehicle.loadList failed: ' + key, details: err });
      return [];
    }
  }

  function options(list, parentId) {
    const def = CHILD_LISTS[list];
    if (!def || !parentId) return [];
    try {
      const sql = 'SELECT id, name' + (def.extra ? ', ' + def.extra : '') +
        ' FROM ' + def.table + " WHERE isinactive = 'F' AND " + def.parent + ' = ?' +
        ' AND ROWNUM <= ' + MAX_OPTIONS + ' ORDER BY name';
      return run(sql, [Number(parentId)]).map(shapeOption);
    } catch (err) {
      log.error({ title: 'portal_vehicle.options failed: ' + list, details: err });
      return [];
    }
  }

  /** @returns {{id:number, tranid:string, entity:number, entityName:string, row:Object}|null} */
  function findOpportunity(oppTranId) {
    const cols = [
      't.id', 't.tranid', 't.entity', 'BUILTIN.DF(t.entity) AS entityname',
      't.' + V.OPP.VEHICLE_NUMBER + ' AS vehnum',
      't.' + V.OPP.RTO + ' AS rto',
      't.' + V.OPP.SUM_INSURED + ' AS suminsured',
      't.' + V.OPP.EXCESS + ' AS excess',
      't.' + V.OPP.POLICY_TYPE + ' AS ptype',
      't.' + V.OPP.VEHICLE + ' AS vehicle'
    ];
    if (hasHorsepower()) cols.push('t.' + HP.OPP_FIELD + ' AS horsepower');
    const rows = run('SELECT ' + cols.join(', ') + " FROM transaction t WHERE t.type = 'Opprtnty' AND t.tranid = ?",
      [String(oppTranId)]);
    if (!rows.length) return null;
    const r = rows[0];
    return { id: Number(r.id), tranid: r.tranid, entity: Number(r.entity), entityName: r.entityname, row: r };
  }

  function isBlank(v) { return v === null || v === undefined || v === ''; }

  function toPortalValue(f, v) {
    if (isBlank(v)) return '';
    if (f.kind === 'date' && v instanceof Date) {
      const p = n => (n < 10 ? '0' : '') + n;
      return v.getFullYear() + '-' + p(v.getMonth() + 1) + '-' + p(v.getDate());
    }
    return String(v);
  }

  /** Values of the Vehicle Insured already linked on the opportunity, as a template. */
  function copyFromLinkedVehicle(vehicleId) {
    const out = {};
    try {
      const rec = record.load({ type: V.RECORD, id: vehicleId });
      Object.keys(FIELDS).forEach(k => {
        if (k === 'opportunity' || k === 'customer' || k === 'reg' || k === 'chassis' || k === 'engine') return; // per-vehicle, never copied
        const v = toPortalValue(FIELDS[k], rec.getValue({ fieldId: FIELDS[k].id }));
        if (v !== '') out[k] = v;
      });
    } catch (err) {
      log.error({ title: 'portal_vehicle.copyFromLinkedVehicle failed', details: err });
    }
    return out;
  }

  function prefill(oppTranId) {
    const opp = findOpportunity(oppTranId);
    if (!opp) throw new Error('Opportunity ' + oppTranId + ' was not found.');
    const r = opp.row;

    const values = r.vehicle ? copyFromLinkedVehicle(r.vehicle) : {};
    const fromOpp = {
      reg: r.vehnum ? String(r.vehnum).trim() : '',
      rto: r.rto || '',
      sumInsured: isBlank(r.suminsured) ? '' : String(r.suminsured),
      excess: isBlank(r.excess) ? '' : String(r.excess),
      ptype: isBlank(r.ptype) ? '' : String(r.ptype)
    };
    if (hasHorsepower()) fromOpp.horsepower = isBlank(r.horsepower) ? '' : String(r.horsepower);
    Object.keys(fromOpp).forEach(k => { if (fromOpp[k] !== '') values[k] = fromOpp[k]; });

    values.opportunity = String(opp.id);
    values.customer = String(opp.entity);
    // The customer's name without NetSuite's number in front ("3575 Lalmamod Muzaffar" -> "Lalmamod Muzaffar").
    if (!values.insuredName) values.insuredName = String(opp.entityName || '').replace(/^\d+\s+/, '');

    const lists = {};
    Object.keys(LISTS).forEach(k => { lists[k] = loadList(k); });
    lists.model = values.make ? options('model', values.make) : [];
    lists.variant = values.model ? options('variant', values.model) : [];

    return {
      opportunity: { id: opp.id, tranid: opp.tranid, name: opp.entityName, entity: opp.entity },
      values: values,
      prefilled: Object.keys(values),
      lists: lists,
      required: REQUIRED,
      hasHorsepower: hasHorsepower()
    };
  }

  function convert(f, v) {
    if (isBlank(v)) return null;
    switch (f.kind) {
      case 'currency':
      case 'int': {
        const n = Number(String(v).replace(/,/g, ''));
        if (isNaN(n)) throw new Error('"' + v + '" is not a number.');
        return f.kind === 'int' ? Math.round(n) : n;
      }
      case 'date': {
        const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) throw new Error('"' + v + '" is not a date.');
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      }
      case 'select': return String(v);
      default: return String(v);
    }
  }

  /**
   * @param {string} oppTranId
   * @param {Object} values  portal key -> value (see FIELDS)
   * @returns {{id:number, name:string}}
   */
  function create(oppTranId, values) {
    const opp = findOpportunity(oppTranId);
    if (!opp) throw new Error('Opportunity ' + oppTranId + ' was not found.');
    const vals = Object.assign({}, values || {}, {
      opportunity: String(opp.id), customer: String(opp.entity) // never from the browser
    });

    const missing = REQUIRED.filter(k => FIELDS[k] && isBlank(vals[k]));
    if (missing.length) throw new Error('Required: ' + missing.join(', ') + '.');

    const rec = record.create({ type: V.RECORD, isDynamic: false });
    const reg = String(vals.reg).trim().toUpperCase();
    try { rec.setValue({ fieldId: 'name', value: reg }); } catch (e) { /* record type without a name field */ }

    Object.keys(FIELDS).forEach(k => {
      if (!(k in vals)) return;
      const v = convert(FIELDS[k], k === 'reg' ? reg : vals[k]);
      if (v !== null) rec.setValue({ fieldId: FIELDS[k].id, value: v });
    });

    const id = rec.save({ ignoreMandatoryFields: false });
    return { id: id, name: reg };
  }

  /** Every Vehicle Insured field as display text (dropdowns by their names). */
  function displayCol(k) {
    const f = FIELDS[k];
    if (k === 'opportunity') return '(SELECT t.tranid FROM transaction t WHERE t.id = v.' + f.id + ') AS opportunity';
    if (f.kind === 'select') return 'BUILTIN.DF(v.' + f.id + ') AS ' + k;
    if (f.kind === 'date') return "TO_CHAR(v." + f.id + ", 'DD/MM/YYYY') AS " + k;
    return 'v.' + f.id + ' AS ' + k;
  }

  function displayCols() {
    return Object.keys(FIELDS).map(displayCol);
  }

  const LIST_KEYS = ['reg', 'opportunity', 'insuredName', 'customer', 'make', 'model', 'year', 'chassis', 'sumInsured'];

  /**
   * Every Vehicle Insured, newest first, one page at a time, for the
   * portal's Vehicles Insured page. q searches the registration number,
   * chassis number, insured name, customer and opportunity number.
   * @returns {{rows: Array, page: number, hasMore: boolean}}
   */
  function listAll(q, page, pageSize, filters) {
    filters = filters || {};
    page = Math.max(1, Number(page) || 1);
    pageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));
    const params = [];
    let where = "v.isinactive = 'F'";
    const term = String(q || '').trim().toLowerCase();
    if (term) {
      const like = '%' + term + '%';
      where += ' AND (LOWER(v.name) LIKE ? OR LOWER(v.' + FIELDS.reg.id + ') LIKE ? OR LOWER(v.' + FIELDS.chassis.id + ') LIKE ?' +
        ' OR LOWER(v.' + FIELDS.insuredName.id + ') LIKE ? OR LOWER(BUILTIN.DF(v.' + FIELDS.customer.id + ')) LIKE ?' +
        ' OR v.' + FIELDS.opportunity.id + " IN (SELECT t.id FROM transaction t WHERE t.type = 'Opprtnty' AND LOWER(t.tranid) LIKE ?))";
      params.push(like, like, like, like, like, like);
    }
    if (filters.make) { where += ' AND v.' + FIELDS.make.id + ' = ?'; params.push(Number(filters.make)); }
    if (filters.model) { where += ' AND v.' + FIELDS.model.id + ' = ?'; params.push(Number(filters.model)); }
    const first = (page - 1) * pageSize;
    const sql = 'SELECT * FROM (SELECT q.*, ROWNUM rnum FROM (' +
      'SELECT v.id, v.name, ' + LIST_KEYS.map(displayCol).join(', ') +
      ' FROM ' + V.RECORD + ' v WHERE ' + where + ' ORDER BY v.id DESC' +
      ') q WHERE ROWNUM <= ?) WHERE rnum > ?';
    params.push(first + pageSize + 1, first);
    const rows = run(sql, params).map(r => {
      const o = { id: String(r.id) };
      LIST_KEYS.forEach(k => { const x = r[k.toLowerCase()]; o[k] = x === null || x === undefined ? '' : String(x); });
      if (!o.reg) o.reg = r.name || '';
      o.sumInsured = Number(o.sumInsured) || 0;
      return o;
    });
    return { rows: rows.slice(0, pageSize), page: page, hasMore: rows.length > pageSize };
  }

  function displayValues(r) {
    const values = {};
    Object.keys(FIELDS).forEach(k => {
      const v = r[k.toLowerCase()]; // SuiteQL returns lower-case keys
      values[k] = v === null || v === undefined ? '' : String(v);
    });
    return values;
  }

  /** The vehicles on an opportunity, with all their fields (for the Vehicles insured subtab). */
  function listForOpportunity(oppTranId) {
    const opp = findOpportunity(oppTranId);
    if (!opp) return [];
    const sql = 'SELECT v.id, v.name, ' + displayCols().join(', ') +
      ' FROM ' + V.RECORD + ' v WHERE v.' + FIELDS.opportunity.id + ' = ? ORDER BY v.id DESC';
    return run(sql, [opp.id]).map(r => {
      const values = displayValues(r);
      if (!values.reg) values.reg = r.name || '';
      return {
        id: r.id, reg: values.reg, make: values.make, model: values.model, cc: values.cc,
        horsepower: values.horsepower || '', sumInsured: Number(values.sumInsured) || 0, values: values
      };
    });
  }

  /**
   * One Vehicle Insured for display: every field as text (dropdowns by
   * their names) plus the opportunity it belongs to.
   */
  function get(id) {
    const rows = run('SELECT v.id, v.name, ' + displayCols().join(', ') + ' FROM ' + V.RECORD + ' v WHERE v.id = ?', [Number(id)]);
    if (!rows.length) return null;
    const r = rows[0];
    const values = displayValues(r);
    return { id: r.id, name: values.reg || r.name || '', values: values, hasHorsepower: hasHorsepower() };
  }

  // Print layout when no Advanced PDF template is set: the same sections
  // and labels as the portal's Vehicle Insured page.
  const PRINT_SECTIONS = [
    ['Primary', [['reg', 'Registration number'], ['opportunity', 'Opportunity'], ['insuredName', 'Insured name'],
      ['sumInsured', 'Sum insured'], ['customer', 'Customer'], ['chassis', 'Chassis number'], ['fleet', 'In fleet'], ['excess', 'Excess']]],
    ['Vehicle details', [['vclass', 'Vehicle class'], ['body', 'Body type'], ['seats', 'Seating capacity'], ['regDate', 'Registration date'],
      ['ptype', 'Vehicle policy type'], ['rto', 'RTO'], ['pcc', 'Passenger carrying capacity'], ['fuel', 'Fuel type'],
      ['make', 'Make'], ['cc', 'Cubic capacity'], ['horsepower', 'Horsepower'], ['colour', 'Colour'], ['model', 'Model'],
      ['year', 'Year of manufacture'], ['engine', 'Engine number'], ['students', 'Num. of student'], ['variant', 'Variant'],
      ['month', 'Month of manufacture'], ['trailer', 'Trailer attached'], ['remarks', 'Remarks']]]
  ];
  const xmlEsc = s => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const money = v => (v === '' || isNaN(Number(v))) ? v : 'MUR ' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /**
   * The Vehicle Insured as a PDF. With V.PRINT_TEMPLATE set (the script id
   * of an Advanced PDF/HTML template made for this record), NetSuite's own
   * template is used, so it prints exactly as in NetSuite; otherwise a plain
   * two-column layout of every field.
   * @returns {{name: string, mime: string, base64: string}}
   */
  function printPdf(id) {
    const v = get(id);
    if (!v) throw new Error('Vehicle not found.');
    const name = ('Vehicle_' + (v.name || id)).replace(/[^\w.-]+/g, '_') + '.pdf';
    let pdf;
    if (V.PRINT_TEMPLATE) {
      const r = render.create();
      r.setTemplateByScriptId({ scriptId: V.PRINT_TEMPLATE });
      r.addRecord({ templateName: 'record', record: record.load({ type: V.RECORD, id: Number(id) }) });
      pdf = r.renderAsPdf();
    } else {
      const vals = v.values || {};
      const rows = PRINT_SECTIONS.map(sec => {
        const fields = sec[1].filter(f => f[0] !== 'horsepower' || v.hasHorsepower);
        let cells = '';
        for (let i = 0; i < fields.length; i += 2) {
          const cell = f => {
            if (!f) return '<td></td><td></td>';
            let val = vals[f[0]] === undefined ? '' : vals[f[0]];
            if (f[0] === 'sumInsured' || f[0] === 'excess') val = money(val);
            return '<td class="l">' + xmlEsc(f[1]) + '</td><td class="v">' + xmlEsc(val || '-') + '</td>';
          };
          cells += '<tr>' + cell(fields[i]) + cell(fields[i + 1]) + '</tr>';
        }
        return '<p class="h">' + xmlEsc(sec[0]) + '</p><table class="g">' + cells + '</table>';
      }).join('');
      const xml = '<?xml version="1.0"?><!DOCTYPE pdf PUBLIC "-//big.faceless.org//report" "report-1.1.dtd">' +
        '<pdf><head><style>' +
        'body{font-family:Helvetica,sans-serif;font-size:9pt;color:#222}' +
        '.t{font-size:16pt;font-weight:bold;margin:0}.s{color:#666;margin:2px 0 14px 0}' +
        '.h{font-size:10.5pt;font-weight:bold;border-bottom:1px solid #999;padding-bottom:3px;margin:14px 0 6px 0}' +
        'table.g{width:100%}td{padding:4px 6px 4px 0;vertical-align:top}td.l{color:#666;width:22%}td.v{width:28%}' +
        '</style></head><body size="A4">' +
        '<table style="width:100%"><tr><td><p class="t">Vehicle Insured</p>' +
        '<p class="s">' + xmlEsc(v.name || '') + (vals.opportunity ? ' - ' + xmlEsc(vals.opportunity) : '') + '</p></td>' +
        '<td align="right" style="color:#666">Safelane Insurance Brokers Ltd</td></tr></table>' +
        rows + '</body></pdf>';
      pdf = render.xmlToPdf({ xmlString: xml });
    }
    return { name: name, mime: 'application/pdf', base64: pdf.getContents() };
  }

  /**
   * Every SIB Motor opportunity, newest first, for the Opportunity
   * dropdown on a New Vehicle Insured started from the Vehicles Insured
   * page (a vehicle always belongs to an opportunity). Read in pages.
   */
  function oppOptions() {
    const out = [];
    const paged = query.runSuiteQLPaged({
      query: "SELECT t.id, t.tranid, BUILTIN.DF(t.entity) AS name, BUILTIN.DF(t.entitystatus) AS status FROM transaction t" +
        " JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'" +
        " WHERE t.type = 'Opprtnty' AND tl.subsidiary = 11 AND t." + V.OPP.TYPE_FIELD + ' = 1 ORDER BY t.id DESC',
      pageSize: 1000
    });
    paged.pageRanges.forEach(range => {
      paged.fetch({ index: range.index }).data.asMappedResults().forEach(r => {
        out.push({ id: r.tranid, name: r.name || '', status: r.status || '' });
      });
    });
    return out;
  }

  /**
   * Make and Model filter lists for the Vehicles Insured page: only the
   * makes and models some vehicle actually has (models of one make when
   * make is given), A to Z.
   */
  function filterOptions(make) {
    const used = (field, extra) => 'SELECT v.' + field + ' FROM ' + V.RECORD + " v WHERE v.isinactive = 'F' AND v." + field + ' IS NOT NULL' + (extra || '');
    const makes = run('SELECT m.id, m.name FROM ' + LISTS.make.table + ' m WHERE m.id IN (' + used(FIELDS.make.id) + ') ORDER BY m.name')
      .map(r => ({ id: String(r.id), name: r.name }));
    const params = [];
    let extra = '';
    if (make) { extra = ' AND v.' + FIELDS.make.id + ' = ?'; params.push(Number(make)); }
    const models = run('SELECT m.id, m.name FROM ' + CHILD_LISTS.model.table + ' m WHERE m.id IN (' + used(FIELDS.model.id, extra) + ') ORDER BY m.name', params)
      .map(r => ({ id: String(r.id), name: r.name }));
    return { make: makes, model: models };
  }

  return { prefill, options, create, listForOpportunity, listAll, filterOptions, oppOptions, get, printPdf };
});
