/**
 * Documents and follow-ups (A9):
 *   print     - the record's PDF from NetSuite's own templates: the form's
 *               Advanced PDF template for transactions, and the ITBS CIF
 *               print-outs (Print Client Form / Print Corporate Form) for
 *               prospects. Returned as base64 so the portal can preview it.
 *   email     - sent through NetSuite (N/email) with the PDF attached;
 *               relatedRecords files the message on the record's
 *               Communication subtab, so it shows in NetSuite too.
 *   activity  - a note, phone call or task saved against the record.
 *   list      - notes, calls, tasks and emails already on the record.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['require', 'N/render', 'N/email', 'N/record', 'N/query', 'N/search', 'N/log'],
(require, render, email, record, query, search, log) => {

  const ENTITY_TYPES = ['lead', 'prospect', 'customer'];
  const clean = v => String(v === undefined || v === null ? '' : v).trim();
  const isTran = t => ENTITY_TYPES.indexOf(t) === -1 && t.indexOf('customrecord') !== 0;

  // The ITBS CIF print Suitelets (itbs_sib_print_btn.js buttons).
  const CIF_PERSON = '/SuiteScripts/_itbs_sl_client_test';
  const CIF_COMPANY = '/SuiteScripts/ITBS_SL_Corporate_printout';

  /** Run an ITBS print Suitelet in-process and keep the file it writes. */
  function runPrintSuitelet(path, id) {
    let file = null, text = '';
    const ctx = {
      request: { method: 'GET', parameters: { id: String(id) }, headers: {} },
      response: {
        writeFile: f => { file = f; }, writeFilePage: f => { file = f; },
        write: o => { text += typeof o === 'string' ? o : (o && o.output) || ''; },
        setHeader: () => {}, addHeader: () => {}
      }
    };
    require([path], mod => mod.onRequest(ctx));
    if (!file) throw new Error(text || 'The CIF print-out did not produce a PDF for this client.');
    return file;
  }

  /**
   * @returns {{name: string, mime: string, base64: string}}
   */
  function print(nsType, nsId, displayId) {
    let file;
    if (nsType === 'prospect' || nsType === 'lead' || nsType === 'customer') {
      const f = search.lookupFields({ type: search.Type.CUSTOMER, id: nsId, columns: ['isperson'] });
      file = runPrintSuitelet(f.isperson === true || f.isperson === 'T' ? CIF_PERSON : CIF_COMPANY, nsId);
    } else if (isTran(nsType)) {
      file = render.transaction({ entityId: Number(nsId), printMode: render.PrintMode.PDF });
    } else {
      throw new Error('There is no NetSuite print template for this record type.');
    }
    const name = (clean(displayId) || 'document').replace(/[^\w.-]+/g, '_') + '.pdf';
    return { name, mime: 'application/pdf', base64: file.getContents(), file };
  }

  /**
   * Send an email from the user through NetSuite, optionally with the PDF.
   * @param {Object} m { to, cc, subject, body, attachPdf }
   */
  function sendEmail(nsType, nsId, displayId, m, user) {
    const to = clean(m.to).split(/[;,]\s*/).filter(Boolean);
    if (!to.length) throw new Error('Enter who the email goes to.');
    if (to.some(a => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a))) throw new Error('One of the email addresses is not valid.');
    if (!clean(m.subject)) throw new Error('Enter a subject.');
    const attachments = [];
    if (m.attachPdf) {
      const doc = print(nsType, nsId, displayId);
      doc.file.name = doc.name;
      attachments.push(doc.file);
    }
    const related = {};
    if (isTran(nsType)) related.transactionId = Number(nsId);
    else if (ENTITY_TYPES.indexOf(nsType) !== -1) related.entityId = Number(nsId);
    else related.customRecord = { id: Number(nsId), recordType: nsType };
    const cc = clean(m.cc).split(/[;,]\s*/).filter(Boolean);
    email.send({
      author: Number(user.id),
      recipients: to,
      cc: cc.length ? cc : undefined,
      subject: clean(m.subject).slice(0, 200),
      body: clean(m.body).replace(/[<>]/g, c => (c === '<' ? '&lt;' : '&gt;')).replace(/\n/g, '<br>'),
      attachments: attachments.length ? attachments : undefined,
      relatedRecords: related
    });
    return { message: 'Email sent to ' + to.join(', ') + (attachments.length ? ' with the PDF attached' : '') + '. It is saved on the record in NetSuite.' };
  }

  /**
   * Note, phone call or task on the record.
   * @param {Object} a { kind: 'note'|'call'|'task', title, text, due (YYYY-MM-DD) }
   */
  function addActivity(nsType, nsId, a, user, customerId) {
    const title = clean(a.title);
    if (!title) throw new Error('Enter a title.');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(clean(a.due)) ? clean(a.due).split('-').map(Number) : null;
    let rec;
    if (a.kind === 'note') {
      rec = record.create({ type: record.Type.NOTE });
      rec.setValue({ fieldId: 'title', value: title.slice(0, 199) });
      rec.setValue({ fieldId: 'note', value: clean(a.text).slice(0, 3900) });
      if (isTran(nsType)) rec.setValue({ fieldId: 'transaction', value: Number(nsId) });
      else if (ENTITY_TYPES.indexOf(nsType) !== -1) rec.setValue({ fieldId: 'entity', value: Number(nsId) });
      else { rec.setValue({ fieldId: 'recordtype', value: nsType }); rec.setValue({ fieldId: 'record', value: Number(nsId) }); }
    } else if (a.kind === 'call' || a.kind === 'task') {
      rec = record.create({ type: a.kind === 'call' ? record.Type.PHONE_CALL : record.Type.TASK });
      rec.setValue({ fieldId: 'title', value: title.slice(0, 199) });
      rec.setValue({ fieldId: 'message', value: clean(a.text).slice(0, 3900) });
      if (user && user.id) { try { rec.setValue({ fieldId: 'assigned', value: Number(user.id) }); } catch (e) { log.debug('assigned skipped', e.message); } }
      if (day) rec.setValue({ fieldId: a.kind === 'task' ? 'duedate' : 'startdate', value: new Date(day[0], day[1] - 1, day[2]) });
      if (ENTITY_TYPES.indexOf(nsType) !== -1) rec.setValue({ fieldId: 'company', value: Number(nsId) });
      else if (isTran(nsType)) {
        try { rec.setValue({ fieldId: 'transaction', value: Number(nsId) }); } catch (e) { log.debug('transaction link skipped', e.message); }
        if (customerId) { try { rec.setValue({ fieldId: 'company', value: Number(customerId) }); } catch (e) { log.debug('company skipped', e.message); } }
      } else if (customerId) rec.setValue({ fieldId: 'company', value: Number(customerId) });
    } else {
      throw new Error('Unknown activity.');
    }
    const id = rec.save({ ignoreMandatoryFields: false });
    const label = a.kind === 'note' ? 'Note' : (a.kind === 'call' ? 'Phone call' : 'Task');
    return { id, message: label + ' "' + title + '" saved on the record.' };
  }

  /** Notes, calls, tasks and emails already on the record, newest first. */
  function listActivity(nsType, nsId) {
    const out = [];
    const run = (sql, params, kind) => {
      try {
        query.runSuiteQL({ query: sql, params }).asMappedResults().forEach(r => out.push({
          kind, date: r.d || '', title: r.title || '', text: r.txt || '', who: r.who || '', status: r.status || ''
        }));
      } catch (err) { log.error({ title: 'portal_docs.listActivity ' + kind + ' failed', details: err }); }
    };
    const id = Number(nsId);
    // User notes aren't exposed to SuiteQL - read them through a search join.
    try {
      const type = isTran(nsType) ? search.Type.TRANSACTION : (ENTITY_TYPES.indexOf(nsType) !== -1 ? search.Type.CUSTOMER : nsType);
      const filters = [['internalid', 'anyof', String(id)]];
      if (isTran(nsType)) filters.push('AND', ['mainline', 'is', 'T']);
      const cols = ['notedate', 'title', 'note', 'author'].map(n => search.createColumn({ name: n, join: 'userNotes' }));
      search.create({ type, filters, columns: cols }).run().getRange({ start: 0, end: 100 }).forEach(r => {
        const title = r.getValue(cols[1]);
        if (!title && !r.getValue(cols[2])) return;
        out.push({ kind: 'Note', date: r.getValue(cols[0]) || '', title: title || '', text: r.getValue(cols[2]) || '', who: r.getText(cols[3]) || '', status: '' });
      });
    } catch (err) { log.error({ title: 'portal_docs.listActivity notes failed', details: err }); }
    if (isTran(nsType)) {
      run('SELECT m.messagedate AS d, m.subject AS title, BUILTIN.DF(m.author) AS who FROM message m WHERE m.transaction = ?', [id], 'Email');
      run('SELECT p.startdate AS d, p.title, BUILTIN.DF(p.assigned) AS who, p.status FROM phonecall p WHERE p.transaction = ?', [id], 'Call');
      run('SELECT k.duedate AS d, k.title, BUILTIN.DF(k.assigned) AS who, k.status FROM task k WHERE k.transaction = ?', [id], 'Task');
    } else if (ENTITY_TYPES.indexOf(nsType) !== -1) {
      run('SELECT m.messagedate AS d, m.subject AS title, BUILTIN.DF(m.author) AS who FROM message m WHERE m.entity = ?', [id], 'Email');
      run('SELECT p.startdate AS d, p.title, BUILTIN.DF(p.assigned) AS who, p.status FROM phonecall p WHERE p.company = ?', [id], 'Call');
      run('SELECT k.duedate AS d, k.title, BUILTIN.DF(k.assigned) AS who, k.status FROM task k WHERE k.company = ?', [id], 'Task');
    }
    return out;
  }

  return { print, sendEmail, addActivity, listActivity };
});
