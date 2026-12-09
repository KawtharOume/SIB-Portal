/**
 * Portal read layer.
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/query', 'N/log', './constants'], (query, log, C) => {

  /**
   * Dashboard counts for the portal index, in one round trip.
   * Governance: ~10 units.
   *
   * @returns {Object} counts
   * @returns {number} counts.pendingApprovals
   * @returns {number} counts.openSpecs
   * @returns {number} counts.openQuotes
   * @returns {number} counts.openInvoices
   */
  function dashboardCounts() {
    const sql = [
      "SELECT 'pendingApprovals' AS k, COUNT(*) AS n FROM transaction",
      " WHERE type = 'PurchOrd' AND status = ?",
      "UNION ALL",
      "SELECT 'openSpecs', COUNT(*) FROM transaction",
      " WHERE recordtype = ? AND status NOT IN ('Closed')",
      "UNION ALL",
      "SELECT 'openQuotes', COUNT(*) FROM transaction",
      " WHERE type = 'Estimate' AND status = 'Estimate:A'",
      "UNION ALL",
      "SELECT 'openInvoices', COUNT(*) FROM transaction",
      " WHERE type = 'CustInvc' AND status = 'CustInvc:A'"
    ].join(' ');

    const out = {
      pendingApprovals: 0, openSpecs: 0, openQuotes: 0, openInvoices: 0
    };

    try {
      const rows = query.runSuiteQL({
        query: sql,
        params: [C.STATUS.PO_PENDING_APPROVAL, C.RECORD.SPEC_SLIP]
      }).asMappedResults();
      rows.forEach(r => { out[r.k] = Number(r.n) || 0; });
    } catch (err) {
      // A failed count must not blank the portal.
      log.error({ title: 'dashboardCounts failed', details: err });
    }
    return out;
  }

  return { dashboardCounts };
});
