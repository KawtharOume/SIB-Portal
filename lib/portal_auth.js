/**
 * SIB Operations Portal - username/password login.
 *
 * Adapted from the ITBS Procurement Portal's AuthenticationManager (same
 * password-check-field + signed-cookie-token + optional Google Authenticator
 * pattern), trimmed to just what SIB needs: no per-role page assignment, no
 * per-role portal color, no approver chain - this account's SIB Portal Role
 * records (customrecord_itbs_smp_role) already carry the capability flags,
 * so login here resolves straight into that, the same shape resolveUser()
 * in the Suitelet already returns for a native NetSuite session.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/search', 'N/record', 'N/crypto', 'N/encode', 'N/log', './constants'],
(search, record, crypto, encode, log, C) => {

  const A = C.ACCESS;

  // Signed session token. HMAC-SHA256(secret + '::' + payload) over a
  // base64url JSON payload {employeeId, accessId, exp} - not a JWT library,
  // just enough to make the 'sibauth' cookie tamper-evident and expiring.
  // This secret is SIB-portal-specific - never share it with another app's
  // token secret, or a valid session in one app would forge one in the other.
  const AUTH_TOKEN_SECRET = 'sib-portal-session-v1::ff6f7c1642f741d69aa6401c19a516fbcdebc923aa1235a48dc037ddc20615cc';

  function createToken(payload) {
    const body = { employeeId: payload.employeeId, accessId: payload.accessId, exp: Date.now() + C.AUTH_TOKEN_TTL_MS };
    const json = JSON.stringify(body);
    const payloadB64 = encode.convert({
      string: json, inputEncoding: encode.Encoding.UTF_8, outputEncoding: encode.Encoding.BASE_64_URL_SAFE
    });
    const h = crypto.createHash({ algorithm: crypto.HashAlg.SHA256 });
    h.update({ input: AUTH_TOKEN_SECRET + '::' + payloadB64, inputEncoding: encode.Encoding.UTF_8 });
    const sig = h.digest({ outputEncoding: encode.Encoding.BASE_64_URL_SAFE });
    return payloadB64 + '.' + sig;
  }

  function verifyAuthToken(token) {
    try {
      const parts = String(token || '').split('.');
      if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
      const [payloadB64, sig] = parts;
      const h = crypto.createHash({ algorithm: crypto.HashAlg.SHA256 });
      h.update({ input: AUTH_TOKEN_SECRET + '::' + payloadB64, inputEncoding: encode.Encoding.UTF_8 });
      const expectedSig = h.digest({ outputEncoding: encode.Encoding.BASE_64_URL_SAFE });
      if (expectedSig !== sig) return null;
      const json = encode.convert({
        string: payloadB64, inputEncoding: encode.Encoding.BASE_64_URL_SAFE, outputEncoding: encode.Encoding.UTF_8
      });
      const payload = JSON.parse(json);
      if (!payload || !payload.exp || Date.now() > Number(payload.exp)) return null;
      if (!payload.employeeId) return null;
      return payload;
    } catch (e) {
      return null;
    }
  }

  /** Parse the 'sibauth=<employeeId>.<token>' cookie off a Suitelet request. */
  function getAuthCookie(request) {
    try {
      const cookieHeader = (request.headers && (request.headers.cookie || request.headers.Cookie)) || '';
      if (!cookieHeader) return null;
      const found = cookieHeader.split(';').find(p => p.trim().indexOf(C.AUTH_COOKIE_NAME + '=') === 0);
      if (!found) return null;
      const raw = found.trim().substring((C.AUTH_COOKIE_NAME + '=').length);
      const dot = raw.indexOf('.');
      if (dot <= 0) return null;
      const employeeId = parseInt(raw.substring(0, dot), 10);
      const token = raw.substring(dot + 1);
      if (!employeeId || !token) return null;
      return { employeeId, token };
    } catch (e) {
      log.error({ title: 'portal_auth.getAuthCookie failed', details: e });
      return null;
    }
  }

  // ===== Google Authenticator (TOTP) - pure JS, no external service =====
  // NetSuite's N/crypto has no TOTP helper, so the RFC 4226/6238 pieces
  // (HMAC-SHA1 over a moving counter) are implemented directly. Same code
  // as the procurement portal's, verbatim - it's self-contained standard
  // algorithm, no NetSuite API dependency to diverge on.

  function normalizeBase32(input) {
    return String(input || '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/g, '');
  }

  function generateBase32Secret(length = 32) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let secret = '';
    for (let i = 0; i < length; i++) secret += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    return secret;
  }

  function base32ToBytes(base32) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = normalizeBase32(base32);
    let bits = '';
    for (let i = 0; i < clean.length; i++) {
      const val = alphabet.indexOf(clean[i]);
      if (val === -1) throw new Error('Invalid base32 secret');
      bits += val.toString(2).padStart(5, '0');
    }
    const bytes = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.substring(i, i + 8), 2));
    return bytes;
  }

  function leftRotate(value, shift) {
    return ((value << shift) | (value >>> (32 - shift))) >>> 0;
  }

  function sha1Bytes(messageBytes) {
    const bytes = messageBytes.slice();
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0);
    bytes.push((bitLen >>> 24) & 0xff, (bitLen >>> 16) & 0xff, (bitLen >>> 8) & 0xff, bitLen & 0xff);

    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;

    for (let i = 0; i < bytes.length; i += 64) {
      const w = new Array(80);
      const chunk = bytes.slice(i, i + 64);
      for (let j = 0; j < 16; j++) {
        w[j] = ((chunk[j * 4] << 24) | (chunk[j * 4 + 1] << 16) | (chunk[j * 4 + 2] << 8) | (chunk[j * 4 + 3])) >>> 0;
      }
      for (let j = 16; j < 80; j++) w[j] = leftRotate((w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16]) >>> 0, 1);

      let a = h0, b = h1, c = h2, d = h3, e = h4;
      for (let j = 0; j < 80; j++) {
        let f, k;
        if (j < 20)      { f = (b & c) | ((~b) & d);        k = 0x5A827999; }
        else if (j < 40) { f = b ^ c ^ d;                   k = 0x6ED9EBA1; }
        else if (j < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
        else             { f = b ^ c ^ d;                   k = 0xCA62C1D6; }
        const temp = (leftRotate(a, 5) + f + e + k + w[j]) >>> 0;
        e = d; d = c; c = leftRotate(b, 30) >>> 0; b = a; a = temp;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }

    return [
      (h0>>>24)&0xff,(h0>>>16)&0xff,(h0>>>8)&0xff,h0&0xff,
      (h1>>>24)&0xff,(h1>>>16)&0xff,(h1>>>8)&0xff,h1&0xff,
      (h2>>>24)&0xff,(h2>>>16)&0xff,(h2>>>8)&0xff,h2&0xff,
      (h3>>>24)&0xff,(h3>>>16)&0xff,(h3>>>8)&0xff,h3&0xff,
      (h4>>>24)&0xff,(h4>>>16)&0xff,(h4>>>8)&0xff,h4&0xff
    ];
  }

  function hmacSha1Bytes(keyBytes, messageBytes) {
    const blockSize = 64;
    let key = keyBytes.slice();
    if (key.length > blockSize) key = sha1Bytes(key);
    while (key.length < blockSize) key.push(0);
    const oKeyPad = [], iKeyPad = [];
    for (let i = 0; i < blockSize; i++) { oKeyPad[i] = key[i] ^ 0x5c; iKeyPad[i] = key[i] ^ 0x36; }
    const innerHash = sha1Bytes(iKeyPad.concat(messageBytes));
    return sha1Bytes(oKeyPad.concat(innerHash));
  }

  function counterToBytes(counter) {
    const bytes = new Array(8).fill(0);
    let c = counter;
    for (let i = 7; i >= 0; i--) { bytes[i] = c & 0xff; c = Math.floor(c / 256); }
    return bytes;
  }

  function hotp(secret, counter, digits = 6) {
    const keyBytes = base32ToBytes(secret);
    const hmac = hmacSha1Bytes(keyBytes, counterToBytes(counter));
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset+1] & 0xff) << 16) |
      ((hmac[offset+2] & 0xff) << 8) | (hmac[offset+3] & 0xff);
    return String(binary % Math.pow(10, digits)).padStart(digits, '0');
  }

  function totp(secret, timeMs = Date.now(), digits = 6, period = 30) {
    return hotp(secret, Math.floor((timeMs / 1000) / period), digits);
  }

  function verify2FACode(secret, otp) {
    try {
      if (!secret || !otp) return false;
      const cleanOtp = String(otp).trim();
      if (!/^\d{6}$/.test(cleanOtp)) return false;
      const now = Date.now();
      // +/- 1 step tolerance for clock drift, same window the procurement
      // portal uses.
      const validCodes = [-60000, -30000, 0, 30000, 60000].map(offset => totp(secret, now + offset));
      return validCodes.includes(cleanOtp);
    } catch (e) {
      log.error({ title: 'portal_auth.verify2FACode failed', details: e });
      return false;
    }
  }

  function buildOtpAuthData(secret, employeeId) {
    const issuer = 'SIB Operations Portal';
    const accountName = `${issuer}:${employeeId}`;
    const otpauth = `otpauth://totp/${encodeURIComponent(accountName)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    const qrUrl = `https://quickchart.io/qr?size=220&text=${encodeURIComponent(otpauth)}`;
    return { issuer, accountName, otpauth, qrUrl };
  }

  // ===== Employee / access record / role lookups =====

  function findEmployeeId(identifier) {
    const raw = String(identifier || '').trim();
    if (/^\d+$/.test(raw)) return parseInt(raw, 10);
    const res = search.create({
      type: search.Type.EMPLOYEE,
      filters: [['isinactive', 'is', 'F'], 'AND', ['email', 'is', raw]],
      columns: [search.createColumn({ name: 'internalid' })]
    }).run().getRange({ start: 0, end: 1 });
    return res.length ? parseInt(res[0].getValue({ name: 'internalid' }), 10) : 0;
  }

  function findAccessRecord(employeeId) {
    const res = search.create({
      type: A.RECORD,
      filters: [[A.EMPLOYEE, 'anyof', employeeId], 'AND', ['isinactive', 'is', 'F']],
      columns: [
        search.createColumn({ name: 'internalid' }),
        search.createColumn({ name: A.ROLE }),
        search.createColumn({ name: A.GOOGLE_AUTH }),
        search.createColumn({ name: A.AUTH_SECRET })
      ]
    }).run().getRange({ start: 0, end: 1 });
    if (!res.length) return null;
    const r = res[0];
    const flag = v => v === true || v === 'T';
    return {
      accessId: parseInt(r.getValue({ name: 'internalid' }), 10),
      roleId: r.getValue({ name: A.ROLE }),
      googleAuth: flag(r.getValue({ name: A.GOOGLE_AUTH })),
      authSecret: r.getValue({ name: A.AUTH_SECRET })
    };
  }

  /** Same capability shape the Suitelet's native-session resolveUser() returns. */
  function getRoleProfile(roleId) {
    if (!roleId) return { name: '', caps: { dashboard: false, approvePO: false, viewAllTran: false }, departments: [] };
    const fields = search.lookupFields({
      type: C.RECORD.PORTAL_ROLE, id: roleId,
      columns: ['name', C.CAP.DASHBOARD, C.CAP.APPROVE_PO, C.CAP.VIEW_ALL_TRAN, C.CAP.DEPARTMENTS]
    }) || {};
    const flag = v => v === true || v === 'T';
    return {
      name: fields.name || '',
      caps: {
        dashboard:   flag(fields[C.CAP.DASHBOARD]),
        approvePO:   flag(fields[C.CAP.APPROVE_PO]),
        viewAllTran: flag(fields[C.CAP.VIEW_ALL_TRAN])
      },
      departments: String(fields[C.CAP.DEPARTMENTS] || '').split(',').map(s => s.trim()).filter(Boolean)
    };
  }

  /**
   * Validate credentials and, if correct, return a signed token to set as
   * the sibauth cookie. Returns a JSON string {status, data, message}:
   *   200 - success, data.token + data.employeeData
   *   206 - password OK, Google Authenticator code needed (data.employeeId)
   *   207 - password OK, first-time 2FA setup (data.qrUrl/otpauth)
   *   400 - rejected (data null, message explains why)
   */
  function login(identifier, password, otp) {
    const title = 'portal_auth.login :: ';
    try {
      const idInput = String(identifier || '').trim();
      const pw = String(password || '');
      if (!idInput || !pw) {
        return JSON.stringify({ status: 400, data: null, message: 'Enter your email or employee ID, and password.' });
      }

      const employeeId = findEmployeeId(idInput);
      if (!employeeId) return JSON.stringify({ status: 400, data: null, message: 'No employee found for that email or ID.' });

      const emp = search.lookupFields({ type: search.Type.EMPLOYEE, id: employeeId, columns: ['firstname', 'lastname', 'email'] });
      if (!emp) return JSON.stringify({ status: 400, data: null, message: 'Invalid employee.' });

      const access = findAccessRecord(employeeId);
      if (!access) return JSON.stringify({ status: 400, data: null, message: 'No portal access has been set up for this employee.' });

      const validPassword = crypto.checkPasswordField({
        recordType: A.RECORD, recordId: access.accessId, fieldId: A.PASSWORD, value: pw
      });
      if (!validPassword) return JSON.stringify({ status: 400, data: null, message: 'Invalid credentials.' });

      const roleProfile = getRoleProfile(access.roleId);

      const finish = () => JSON.stringify({
        status: 200,
        data: {
          token: createToken({ employeeId, accessId: access.accessId }),
          employeeData: {
            employeeId, accessId: access.accessId,
            emailAddress: emp.email || '', firstName: emp.firstname || '', lastName: emp.lastname || '',
            roleId: access.roleId, roleName: roleProfile.name,
            caps: roleProfile.caps, departments: roleProfile.departments
          }
        },
        message: 'OK'
      });

      if (!access.googleAuth) return finish();

      if (!access.authSecret) {
        const secret = generateBase32Secret(32);
        record.submitFields({ type: A.RECORD, id: access.accessId, values: { [A.AUTH_SECRET]: secret } });
        const otpData = buildOtpAuthData(secret, employeeId);
        return JSON.stringify({
          status: 207,
          data: { employeeId, qrUrl: otpData.qrUrl, otpauth: otpData.otpauth, accountName: otpData.accountName },
          message: 'Scan the QR code with Google Authenticator, then enter the 6-digit code.'
        });
      }

      if (!otp) {
        return JSON.stringify({ status: 206, data: { employeeId }, message: 'Enter your Google Authenticator code.' });
      }

      if (!verify2FACode(access.authSecret, otp)) {
        return JSON.stringify({ status: 400, data: null, message: 'Invalid code.' });
      }

      return finish();
    } catch (err) {
      log.error({ title: title + 'error', details: err });
      return JSON.stringify({ status: 400, data: null, message: 'Login failed. Contact the NetSuite administrator.' });
    }
  }

  /**
   * Validate the sibauth cookie on an incoming request. Returns the same
   * profile shape as the Suitelet's native-session resolveUser()
   * ({id, name, email, nsRole, nsRoleName, caps, departments}), or null.
   * Capabilities are re-fetched live on every call, never trusted from the
   * token - a role's capabilities can change without forcing a re-login.
   */
  function validateAuth(request) {
    try {
      const cookie = getAuthCookie(request);
      if (!cookie) return null;

      const tokenPayload = verifyAuthToken(cookie.token);
      if (!tokenPayload || String(tokenPayload.employeeId) !== String(cookie.employeeId)) return null;

      const emp = search.lookupFields({ type: search.Type.EMPLOYEE, id: cookie.employeeId, columns: ['firstname', 'lastname', 'email'] });
      if (!emp) return null;

      const access = findAccessRecord(cookie.employeeId);
      if (!access || access.accessId !== tokenPayload.accessId) return null;

      const roleProfile = getRoleProfile(access.roleId);

      return {
        id: cookie.employeeId,
        name: ((emp.firstname || '') + ' ' + (emp.lastname || '')).trim(),
        email: emp.email || '',
        nsRole: access.roleId,
        nsRoleName: roleProfile.name,
        caps: roleProfile.caps,
        departments: roleProfile.departments
      };
    } catch (err) {
      log.error({ title: 'portal_auth.validateAuth failed', details: err });
      return null;
    }
  }

  /**
   * Diagnostic only - explains WHY validateAuth() would return null, so a
   * failed sign-in can be read back from the audit log instead of needing
   * browser devtools access. Safe to remove once the sibauth cookie flow is
   * confirmed working end to end.
   */
  function debugValidateAuth(request) {
    try {
      const cookieHeader = (request.headers && (request.headers.cookie || request.headers.Cookie)) || '';
      if (!cookieHeader) return 'no Cookie header on this request at all';
      if (cookieHeader.indexOf(C.AUTH_COOKIE_NAME + '=') === -1) {
        return 'Cookie header present but no ' + C.AUTH_COOKIE_NAME + ' in it: ' + cookieHeader.slice(0, 200);
      }
      const cookie = getAuthCookie(request);
      if (!cookie) return C.AUTH_COOKIE_NAME + ' cookie present but malformed (no employeeId.token split)';

      const tokenPayload = verifyAuthToken(cookie.token);
      if (!tokenPayload) return 'cookie present, token signature/expiry check failed';
      if (String(tokenPayload.employeeId) !== String(cookie.employeeId)) {
        return 'token employeeId mismatch: token=' + tokenPayload.employeeId + ' cookie=' + cookie.employeeId;
      }

      const access = findAccessRecord(cookie.employeeId);
      if (!access) return 'no active access record found for employee ' + cookie.employeeId;
      if (access.accessId !== tokenPayload.accessId) {
        return 'accessId mismatch: token=' + tokenPayload.accessId + ' current=' + access.accessId;
      }
      return 'validateAuth should have succeeded - unexpected null, check for a thrown error above this in the log';
    } catch (e) {
      return 'debugValidateAuth threw: ' + e.message;
    }
  }

  return { login, validateAuth, debugValidateAuth };
});
