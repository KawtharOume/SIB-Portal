/**
 * Portal audit logging. Writes to the shared ITBS portal audit log.
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/record', 'N/log', './constants'], (record, log, C) => {

  /**
   * Write one audit entry. Never throws - a logging failure must not
   * fail the user's request.
   * @param {Object} e
   * @param {string} e.action    e.g. 'openPortal', 'createQuotation'
   * @param {string} e.module    e.g. 'Auth', 'Placement', 'Claims'
   * @param {boolean} e.ok
   * @param {string} [e.message]
   * @param {string} [e.recordType]
   * @param {string|number} [e.recordId]
   * @param {Object} e.user      { id, name }
   * Governance: ~20 units per write (record.create + save).
   */
  function write(e) {
    try {
      const r = record.create({ type: C.RECORD.AUDIT_LOG, isDynamic: false });
      r.setValue({ fieldId: 'name',
        value: `${e.action} | ${new Date().toISOString()}`.substring(0, 300) });
      r.setValue({ fieldId: C.AUDIT.ACTION,    value: e.action });
      r.setValue({ fieldId: C.AUDIT.MODULE,    value: e.module });
      r.setValue({ fieldId: C.AUDIT.RESULT,
        value: e.ok ? C.RESULT.SUCCESS : C.RESULT.FAILURE });
      if (e.message)    r.setValue({ fieldId: C.AUDIT.MESSAGE,   value: String(e.message).substring(0, 3000) });
      if (e.recordType) r.setValue({ fieldId: C.AUDIT.REC_TYPE,  value: e.recordType });
      if (e.recordId)   r.setValue({ fieldId: C.AUDIT.REC_ID,    value: String(e.recordId) });
      if (e.user) {
        r.setValue({ fieldId: C.AUDIT.USER_ID,   value: String(e.user.id) });
        r.setValue({ fieldId: C.AUDIT.USER_NAME, value: e.user.name });
      }
      r.save();
    } catch (err) {
      log.error({ title: 'portal_audit.write failed', details: err });
    }
  }

  return { write };
});
