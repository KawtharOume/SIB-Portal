/**
 * SIB Operations Portal - index (landing) Suitelet.
 * Serves the workspace shell and its bootstrap payload.
 *
 * @NApiVersion 2.1
 * @NScriptType Suitelet
 * @NModuleScope SameAccount
 */
define(['N/runtime', 'N/file', 'N/log', 'N/url',
        '../lib/constants', '../lib/portal_query', '../lib/portal_audit',
        '../lib/portal_auth', '../lib/portal_identity', '../lib/portal_perms'],
(runtime, file, log, url, C, pq, audit, pauth, identity, perms) => {

  // portal.html is uploaded as-is and served verbatim, with
  // window.SIB_BOOTSTRAP spliced into <head> before the file's own inline
  // <script> runs later in <body>. There is no separate portal.js - the
  // whole UI lives in this one file. Path must match wherever it was
  // actually uploaded in the File Cabinet - update this if that folder is
  // renamed or moved.
  const UI_FILE_PATH = '/SuiteScripts/ITBS SIB Portal Insurance/sib-portal/ui/portal.html';

  // The companion live-data Suitelet (leads/opportunities/prospects/
  // quotations lists) - create its script + deployment records with these
  // exact IDs, or update them here to match whatever was actually used.
  const DATA_SCRIPT_ID = 'customscript_itbs_sl_portal_data';
  const DATA_DEPLOY_ID = 'customdeploy_itbs_sl_portal_data';

  /** Escape a JSON payload for safe inclusion in a script tag. */
  function safeJson(obj) {
    return JSON.stringify(obj).replace(/</g, '\\u003c');
  }

  /**
   * Load the uploaded portal.html and splice window.SIB_BOOTSTRAP into
   * <head>, so it's defined before portal.html's own inline <script>
   * (at the end of <body>) runs and reads it.
   * Governance: ~10 units (file.load).
   */
  function shell(bootstrap) {
    const uiFile = file.load({ id: UI_FILE_PATH });
    const html = uiFile.getContents();
    const bootScript = '<script>window.SIB_BOOTSTRAP = ' + safeJson(bootstrap) + ';</script>';
    if (html.indexOf('<head>') === -1) {
      throw new Error('portal.html at ' + UI_FILE_PATH + ' has no <head> tag to inject into.');
    }
    return html.replace('<head>', '<head>' + bootScript);
  }

  /** Cookie attributes shared by setting and clearing the sibauth cookie. */
  const COOKIE_ATTRS = '; Path=/; HttpOnly; Secure; SameSite=Lax';

  /**
   * POST body carries employeeId/password[/otp] (form-encoded, same as any
   * GET query string - NetSuite parses both into request.parameters). This
   * is portal.html's real username/password sign-in, for whenever there's
   * no native NetSuite session to read (see lib/portal_identity.js). Always
   * answers JSON; on success also sets the sibauth cookie the next GET will
   * read.
   * Governance: ~10 units (crypto.checkPasswordField) + ~5 (searches).
   */
  function handleLogin(context) {
    const p = context.request.parameters || {};
    context.response.addHeader({ name: 'Content-Type', value: 'application/json' });
    context.response.addHeader({ name: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' });
    context.response.addHeader({ name: 'Pragma', value: 'no-cache' });

    if (!p.employeeId || !p.password) {
      context.response.write(JSON.stringify({ status: 400, data: null, message: 'Enter your email and password.' }));
      return;
    }

    const resultJson = pauth.login(p.employeeId, p.password, p.otp);
    let result = null;
    try { result = JSON.parse(resultJson); } catch (e) { /* fall through, write raw below */ }

    if (result && result.status === 200) {
      const cookieVal = result.data.employeeData.employeeId + '.' + result.data.token;
      context.response.addHeader({
        name: 'Set-Cookie',
        value: C.AUTH_COOKIE_NAME + '=' + cookieVal + '; Max-Age=' + Math.floor(C.AUTH_TOKEN_TTL_MS / 1000) + COOKIE_ATTRS
      });
      audit.write({
        action: 'portalLogin', module: 'Auth', ok: true,
        user: { id: result.data.employeeData.employeeId, name: result.data.employeeData.firstName + ' ' + result.data.employeeData.lastName }
      });
    }

    context.response.write(resultJson);
  }

  /** URL of the companion data Suitelet, or '' if it isn't deployed yet. */
  function dataUrl() {
    try {
      return url.resolveScript({
        scriptId: DATA_SCRIPT_ID, deploymentId: DATA_DEPLOY_ID, returnExternalUrl: false
      });
    } catch (err) {
      // Not deployed yet - portal.html just stays in "sample data" mode.
      return '';
    }
  }

  /**
   * This portal's address inside NetSuite (not the external, no-login one): opened there,
   * the browser brings its NetSuite session, so portal_identity signs the user in with no
   * password (NetSuite asks them to sign in first if they aren't).
   */
  function nsLoginUrl() {
    try {
      const me = runtime.getCurrentScript();
      const path = url.resolveScript({ scriptId: me.id, deploymentId: me.deploymentId, returnExternalUrl: false });
      // resolveScript gives a path (/app/site/hosting/scriptlet.nl?...). The sign-in page runs on the
      // public (no-login) domain, so the path alone would open there, without the NetSuite session:
      // it needs NetSuite's own domain in front.
      if (/^https?:/i.test(path)) return path;
      const host = url.resolveDomain({ hostType: url.HostType.APPLICATION, accountId: runtime.accountId });
      return 'https://' + host + path;
    } catch (err) {
      log.error({ title: 'portal: NetSuite sign-in address not resolved', details: err });
      return '';
    }
  }

  function onRequest(context) {
    if (context.request.method === 'POST') {
      handleLogin(context);
      return;
    }

    const params = context.request.parameters || {};
    let user = null;
    try {
      if (params.logout) {
        // Clear the cookie and render this same response already logged
        // out - simpler than a redirect round trip, and avoids depending on
        // NetSuite's own logout page (which isn't reachable the same way
        // from every account/frame context - see the sign-out history on
        // this file before jumping back to that approach).
        context.response.addHeader({
          name: 'Set-Cookie',
          value: C.AUTH_COOKIE_NAME + '=; Max-Age=0' + COOKIE_ATTRS
        });
      } else {
        user = identity.resolveIdentity(context);
        // A7: the role's rights, so the page can hide what the user can't
        // do. The data Suitelet checks them again on every request.
        if (user) {
          try { user.perms = perms.forBrowser(perms.forUser(user)); }
          catch (e) { log.error({ title: 'portal perms failed', details: e }); }
        }
      }

      const bootstrap = {
        user: user,
        counts: (user && user.caps.dashboard) ? pq.dashboardCounts() : {},
        stages: C.STAGES,
        dataUrl: user ? dataUrl() : '',
        nsLoginUrl: user ? '' : nsLoginUrl(),
        env: runtime.envType,          // SANDBOX | PRODUCTION
        generated: new Date().toISOString()
      };

      context.response.setHeader({
        name: 'Content-Type', value: 'text/html; charset=utf-8'
      });
      // This deployment is Available Without Login, which is exactly the
      // kind of anonymous response Akamai (fronting every NetSuite account
      // domain) defaults to caching at the edge - a browser hard refresh
      // only bypasses the browser's own cache, not Akamai's, so a stale
      // logged-out (or stale logged-in) response can keep being served
      // regardless of what onRequest actually returns on the next real
      // execution. Same headers the procurement portal's Suitelet uses.
      context.response.addHeader({ name: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' });
      context.response.addHeader({ name: 'Pragma', value: 'no-cache' });
      context.response.write(shell(bootstrap));

      if (user) {
        audit.write({ action: 'openPortal', module: 'Auth', ok: true, user: user });
      } else if (!params.logout) {
        // Diagnostic: a login just succeeded but this GET still came back
        // logged out - find out why without needing browser devtools.
        // Safe to remove once sibauth is confirmed working end to end.
        audit.write({ action: 'noAuthOnGet', module: 'Auth', ok: false, message: pauth.debugValidateAuth(context.request) });
      }
    } catch (err) {
      log.error({ title: 'itbs_sl_portal_index failed', details: err });
      audit.write({
        action: 'openPortal', module: 'Auth', ok: false,
        message: err.message, user: user || undefined
      });
      context.response.write('The portal could not be loaded. ' +
        'Please contact the NetSuite administrator.');
    }
  }

  return { onRequest };
});
