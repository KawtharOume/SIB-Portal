/**
 * History (A8): the portal's own audit log (customrecord_itbs_portal_audit_log)
 * for the Audit trail screen, and one record's history - its audit log
 * entries plus NetSuite's system notes (every field change, whoever made
 * it, in the portal or in NetSuite).
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/search', 'N/log', './constants'], (query, search, log, C) => {

  const A = C.AUDIT;
  const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

  function shapeAudit(r) {
    return {
      id: r.id, date: r.created, action: r.action || '', module: r.module || '', result: r.result || '',
      message: r.message || '', recordType: r.rtype || '', recordId: r.rid || '', user: r.uname || ''
    };
  }

  const AUDIT_COLS = `a.id, TO_CHAR(a.created, 'DD/MM/YYYY HH24:MI') AS created, a.${A.ACTION} AS action, a.${A.MODULE} AS module,
    a.${A.RESULT} AS result, a.${A.MESSAGE} AS message, a.${A.REC_TYPE} AS rtype, a.${A.REC_ID} AS rid,
    a.${A.USER_NAME} AS uname`;

  /**
   * The Audit trail screen: newest first, one page at a time.
   * @param {Object} f { q, from, to, module, result, user }
   */
  function auditLog(f, page, pageSize, perms) {
    const where = [], params = [];
    const v = f || {};
    const q = String(v.q || '').trim().toUpperCase().slice(0, 60);
    if (q) {
      where.push(`(UPPER(a.${A.MESSAGE}) LIKE ? OR UPPER(a.${A.ACTION}) LIKE ? OR UPPER(a.${A.USER_NAME}) LIKE ? OR UPPER(a.${A.REC_ID}) LIKE ?)`);
      params.push('%' + q + '%', '%' + q + '%', '%' + q + '%', '%' + q + '%');
    }
    if (isDay(v.from)) { where.push("a.created >= TO_DATE(?, 'YYYY-MM-DD')"); params.push(v.from); }
    if (isDay(v.to)) { where.push("a.created < TO_DATE(?, 'YYYY-MM-DD') + 1"); params.push(v.to); }
    if (v.module) { where.push(`a.${A.MODULE} = ?`); params.push(String(v.module).slice(0, 60)); }
    if (v.result === 'Success' || v.result === 'Failure') { where.push(`a.${A.RESULT} = ?`); params.push(v.result); }
    // Without "view all", people see their own actions only.
    if (perms && perms.scope !== 'all') { where.push(`a.${A.USER_ID} = ?`); params.push(String(perms.userId)); }
    const size = Math.max(1, Math.min(100, Number(pageSize) || 50));
    const pg = Math.max(1, Number(page) || 1);
    const inner = `SELECT ${AUDIT_COLS} FROM ${C.RECORD.AUDIT_LOG} a ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC`;
    const sql = `SELECT * FROM (SELECT inner_q.*, ROWNUM rnum FROM (${inner}) inner_q WHERE ROWNUM <= ${pg * size + 1}) WHERE rnum > ${(pg - 1) * size}`;
    const rows = query.runSuiteQL({ query: sql, params }).asMappedResults();
    return { rows: rows.slice(0, size).map(shapeAudit), hasMore: rows.length > size, page: pg };
  }

  /** The module names in the log, for the Audit trail filter. */
  function auditModules() {
    return query.runSuiteQL({ query: `SELECT a.${A.MODULE} AS name FROM ${C.RECORD.AUDIT_LOG} a WHERE a.${A.MODULE} IS NOT NULL GROUP BY a.${A.MODULE}` })
      .asMappedResults().map(r => r.name).filter(Boolean).sort();
  }

  /** NetSuite system notes for one record, newest first. */
  function systemNotes(nsType, nsId, isTransaction) {
    const type = isTransaction ? search.Type.TRANSACTION : (['lead', 'prospect', 'customer'].indexOf(nsType) !== -1 ? search.Type.CUSTOMER : nsType);
    const filters = [['internalid', 'anyof', String(nsId)]];
    if (isTransaction) filters.push('AND', ['mainline', 'is', 'T']);
    const cols = [
      search.createColumn({ name: 'date', join: 'systemNotes', sort: search.Sort.DESC }),
      search.createColumn({ name: 'name', join: 'systemNotes' }),
      search.createColumn({ name: 'field', join: 'systemNotes' }),
      search.createColumn({ name: 'oldvalue', join: 'systemNotes' }),
      search.createColumn({ name: 'newvalue', join: 'systemNotes' }),
      search.createColumn({ name: 'type', join: 'systemNotes' })
    ];
    const out = [];
    search.create({ type, filters, columns: cols }).run().getRange({ start: 0, end: 100 }).forEach(r => {
      out.push({
        date: r.getValue(cols[0]), user: r.getText(cols[1]) || r.getValue(cols[1]),
        field: r.getText(cols[2]) || r.getValue(cols[2]), from: r.getValue(cols[3]), to: r.getValue(cols[4]),
        type: r.getText(cols[5]) || r.getValue(cols[5])
      });
    });
    return out;
  }

  /**
   * One record's history: portal audit entries + NetSuite system notes.
   * @returns {{audit: Array, notes: Array, notesError: string|null}}
   */
  function forRecord(nsType, nsId, displayId, isTransaction) {
    let audit = [];
    try {
      audit = query.runSuiteQL({
        query: `SELECT * FROM (SELECT ${AUDIT_COLS} FROM ${C.RECORD.AUDIT_LOG} a
                 WHERE (a.${A.REC_ID} = ? AND (a.${A.REC_TYPE} = ? OR a.${A.REC_TYPE} IS NULL)) OR a.${A.MESSAGE} LIKE ?
                 ORDER BY a.id DESC) WHERE ROWNUM <= 50`,
        params: [String(nsId), String(nsType), '%' + String(displayId) + '%']
      }).asMappedResults().map(shapeAudit);
    } catch (err) {
      log.error({ title: 'portal_history.forRecord audit failed', details: err });
    }
    let notes = [], notesError = null;
    try { notes = systemNotes(nsType, nsId, isTransaction); }
    catch (err) {
      log.error({ title: 'portal_history.forRecord system notes failed', details: err });
      notesError = 'NetSuite system notes could not be read for this record (' + (err.message || err) + ').';
    }
    return { audit, notes, notesError };
  }

  return { auditLog, auditModules, forRecord };
});
