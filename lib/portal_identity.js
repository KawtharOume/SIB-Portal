/**
 * Shared identity resolution for every SIB Portal Suitelet.
 *
 * Prefers the portal's own sibauth cookie (see portal_auth.js) over a
 * native NetSuite session, so a signed-in native user never silently
 * overrides someone else's portal-login session - native session is only
 * the fallback, for a visitor with no sibauth cookie at all. Extracted out
 * of itbs_sl_portal_index.js so the data Suitelet uses the exact same
 * resolution instead of a second, divergent copy.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/runtime', 'N/search', 'N/log', './constants', './portal_auth'],
(runtime, search, log, C, pauth) => {

  /**
   * Resolve the native NetSuite session, if any.
   * Governance: ~1 unit (lookupFields) + ~5 (role search).
   */
  function resolveNativeUser() {
    const u = runtime.getCurrentUser();
    // No real session (e.g. Available Without Login and nobody's actually
    // signed in) - runtime.getCurrentUser() still returns an object for the
    // anonymous/Guest execution context, but there's no real identity
    // behind it. Don't treat that as authenticated.
    if (!u || !u.id || Number(u.id) <= 0) return null;

    // u.role is the role's internal ID (e.g. "3"), not its display name -
    // N/runtime's user object has no name field for the role at all
    // (u.roleId is the role's *script* ID, also not a display name). The
    // portal role record is matched by display name, so that name has to
    // be looked up separately.
    let roleName = String(u.role);
    try {
      const fields = search.lookupFields({
        type: search.Type.ROLE, id: u.role, columns: ['name']
      });
      if (fields && fields.name) roleName = fields.name;
    } catch (err) {
      log.error({ title: 'resolveNativeUser role name lookup failed', details: err });
    }

    const profile = {
      id: u.id, name: u.name, email: u.email,
      // native: signed in to NetSuite itself (not the portal login), so
      // nsRole is a NetSuite role id, not a portal role record id.
      native: true, nsRole: u.role, nsRoleName: roleName,
      caps: { dashboard: true, approvePO: false, viewAllTran: false },
      departments: []
    };

    try {
      // Portal role record is matched by name to the NetSuite role.
      const res = search.create({
        type: C.RECORD.PORTAL_ROLE,
        filters: [['name', 'is', roleName], 'AND', ['isinactive', 'is', 'F']],
        columns: [C.CAP.DASHBOARD, C.CAP.APPROVE_PO,
                  C.CAP.VIEW_ALL_TRAN, C.CAP.DEPARTMENTS]
      }).run().getRange({ start: 0, end: 1 });

      if (res.length) {
        const r    = res[0];
        const flag = id => r.getValue(id) === true || r.getValue(id) === 'T';
        profile.caps.dashboard   = flag(C.CAP.DASHBOARD);
        profile.caps.approvePO   = flag(C.CAP.APPROVE_PO);
        profile.caps.viewAllTran = flag(C.CAP.VIEW_ALL_TRAN);
        profile.departments = String(r.getValue(C.CAP.DEPARTMENTS) || '')
          .split(',').map(s => s.trim()).filter(Boolean);
      } else {
        log.audit({
          title: 'No portal role record',
          details: 'NetSuite role "' + roleName + '" has no portal role. Defaults applied.'
        });
      }
    } catch (err) {
      log.error({ title: 'resolveNativeUser failed', details: err });
    }
    return profile;
  }

  /**
   * Resolve whoever is making this request: sibauth cookie first, native
   * NetSuite session as the fallback. Returns null if neither applies.
   */
  function resolveIdentity(context) {
    return pauth.validateAuth(context.request) || resolveNativeUser();
  }

  return { resolveIdentity, resolveNativeUser };
});
