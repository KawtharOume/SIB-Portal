/**
 * Record attachments for the portal - list, preview and upload files
 * attached to a lead/prospect/opportunity/quotation. Stored in the File
 * Cabinet under SuiteScripts > ITBS SIB Portal Insurance > Portal
 * Attachments (internal id below), in one subfolder per record type
 * (Leads, Prospects, Opportunities, Quotations - created on first upload),
 * and named "<resource>_<sanitizedId>_<originalName>" so the portal can
 * find a record's files without a custom record of its own. Each upload
 * is also attached to the NetSuite record itself, so it shows on the
 * record's Communication > Files subtab too.
 *
 * Files never leave this module unvalidated: getFile() always re-checks
 * that the requested file is actually in this record's own attachment
 * list before loading it, so a caller can't read an arbitrary file id.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/file', 'N/search', 'N/encode', 'N/record', 'N/log', 'N/query'], (file, search, encode, record, log, query) => {

  const ATTACH_FOLDER_ID = 403509;
  const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8MB

  // Subfolder per record type, under ATTACH_FOLDER_ID.
  const SUBFOLDER_NAME = { leads: 'Leads', prospects: 'Prospects', customers: 'Customers', opportunities: 'Opportunities', quotations: 'Quotations', vehicles: 'Vehicles Insured',
    specs: 'Specification Slips', placing: 'Placing Orders', claims: 'Claims' };
  // NetSuite record type each resource's files get attached to.
  const ATTACH_TO_TYPE = { leads: 'lead', prospects: 'prospect', customers: 'customer', opportunities: 'opportunity', quotations: 'estimate',
    vehicles: 'customrecord_itbs_ins_vehicles', specs: 'customsale_itbs_ins_specif_slip', placing: 'purchaseorder', claims: 'customrecord_itbs_claim_form_motor' };

  /** The resource's subfolder id, or null if it doesn't exist (and create is false). */
  function subfolderId(resource, create) {
    const name = SUBFOLDER_NAME[resource];
    if (!name) return null;
    const found = search.create({
      type: 'folder',
      filters: [['parent', 'anyof', ATTACH_FOLDER_ID], 'AND', ['name', 'is', name]],
      columns: ['internalid']
    }).run().getRange({ start: 0, end: 1 });
    if (found.length) return Number(found[0].id);
    if (!create) return null;
    const folder = record.create({ type: record.Type.FOLDER });
    folder.setValue({ fieldId: 'name', value: name });
    folder.setValue({ fieldId: 'parent', value: ATTACH_FOLDER_ID });
    const id = folder.save();
    log.audit({ title: 'portal_files folder created', details: name + ' (' + id + ')' });
    return id;
  }

  const MIME_BY_EXT = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
    txt: 'text/plain', csv: 'text/csv', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };

  const FILE_TYPE_BY_EXT = {
    pdf: 'PDF', png: 'PNGIMAGE', jpg: 'JPGIMAGE', jpeg: 'JPGIMAGE', gif: 'GIFIMAGE',
    csv: 'CSV', txt: 'PLAINTEXT', html: 'HTMLDOC', htm: 'HTMLDOC',
    doc: 'WORD', docx: 'WORD', xls: 'EXCEL', xlsx: 'EXCEL',
    bmp: 'BMPIMAGE', tif: 'TIFFIMAGE', tiff: 'TIFFIMAGE', svg: 'SVG'
  };

  function sanitizeId(id) {
    return String(id || '').replace(/[^A-Za-z0-9_-]/g, '-');
  }

  function prefixFor(resource, recordId) {
    return resource + '_' + sanitizeId(recordId) + '_';
  }

  function extOf(name) {
    return (String(name || '').match(/\.([a-z0-9]+)$/i) || [])[1] || '';
  }

  // A file saved in NetSuite without an extension in its name (e.g. "13087JL25 03/08/2026- ID"): its File Type says what it is.
  const EXT_BY_TYPE = { PDF: 'pdf', JPGIMAGE: 'jpg', PNGIMAGE: 'png', GIFIMAGE: 'gif', BMPIMAGE: 'bmp', TIFFIMAGE: 'tif', SVG: 'svg',
    WORD: 'docx', MSDOC: 'doc', EXCEL: 'xlsx', MSEXCEL: 'xls', CSV: 'csv', PLAINTEXT: 'txt' };
  const withExt = (name, type) => (extOf(name) || !EXT_BY_TYPE[String(type || '').toUpperCase()] ? name : name + '.' + EXT_BY_TYPE[String(type).toUpperCase()]);

  function mimeFor(name) {
    return MIME_BY_EXT[extOf(name).toLowerCase()] || 'application/octet-stream';
  }

  /** Files uploaded through the portal itself, under ATTACH_FOLDER_ID. */
  function listPortalFiles(resource, recordId) {
    const prefix = prefixFor(resource, recordId);
    try {
      // The root folder too: uploads made before the per-type subfolders.
      const folders = [ATTACH_FOLDER_ID];
      const sub = subfolderId(resource, false);
      if (sub) folders.push(sub);
      const results = search.create({
        type: 'file',
        filters: [['folder', 'anyof', folders], 'AND', ['name', 'startswith', prefix]],
        columns: [
          search.createColumn({ name: 'internalid', sort: search.Sort.DESC }),
          search.createColumn({ name: 'name' }),
          search.createColumn({ name: 'documentsize' })
        ]
      }).run().getRange({ start: 0, end: 50 });

      return results.map(r => {
        const rawName = r.getValue({ name: 'name' }) || '';
        return {
          id: r.getValue({ name: 'internalid' }),
          name: rawName.indexOf(prefix) === 0 ? rawName.slice(prefix.length) : rawName,
          size: Number(r.getValue({ name: 'documentsize' })) * 1024 || 0, // search gives KB ('filesize' is not a file search column)
        };
      });
    } catch (err) {
      log.error({ title: 'portal_files.listPortalFiles failed', details: err });
      return [];
    }
  }

  // opportunities/quotations are transaction records; leads/prospects are
  // the customer entity record (told apart by stage elsewhere) - both
  // support NetSuite's own Communication > Files attachments, just via a
  // different search type.
  const NATIVE_SEARCH_TYPE = {
    opportunities: 'transaction', quotations: 'transaction', specs: 'transaction',
    leads: 'customer', prospects: 'customer', customers: 'customer',
    vehicles: 'customrecord_itbs_ins_vehicles', claims: 'customrecord_itbs_claim_form_motor'
  };
  const NATIVE_STAGE = { leads: 'LEAD', prospects: 'PROSPECT', customers: 'CUSTOMER' };

  /**
   * The portal's own display id ("OPP/SIB/4769", "LEAD/SIB/3567", ...)
   * isn't a real NetSuite identifier - resolve it back to the record's
   * actual internal id, needed to look up natively-attached files.
   */
  function resolveInternalId(resource, displayId) {
    try {
      // A Vehicle Insured is opened by its internal id; check it exists.
      if (resource === 'vehicles') {
        if (!/^\d+$/.test(String(displayId))) return null;
        const res = search.create({
          type: ATTACH_TO_TYPE.vehicles,
          filters: [['internalid', 'anyof', String(displayId)]],
          columns: [search.createColumn({ name: 'internalid' })]
        }).run().getRange({ start: 0, end: 1 });
        return res.length ? res[0].getValue({ name: 'internalid' }) : null;
      }
      // A claim is opened by its ID (CLM/SIB/...). The Claim Form record has no Name field turned on,
      // so a saved search can't filter by it: SuiteQL reads the generated ID (or takes an internal id).
      if (resource === 'claims') {
        const sql = /^\d+$/.test(String(displayId))
          ? 'SELECT id FROM customrecord_itbs_claim_form_motor WHERE id = ?'
          : 'SELECT id FROM customrecord_itbs_claim_form_motor WHERE name = ?';
        const row = query.runSuiteQL({ query: sql, params: [String(displayId)] }).asMappedResults()[0];
        return row ? String(row.id) : null;
      }
      if (NATIVE_STAGE[resource]) {
        const entityId = String(displayId).replace(/^(LEAD|PRO|CUS)\/SIB\//, '');
        const res = search.create({
          type: 'customer',
          filters: [['entityid', 'is', entityId], 'AND', ['stage', 'anyof', NATIVE_STAGE[resource]]],
          columns: [search.createColumn({ name: 'internalid' })]
        }).run().getRange({ start: 0, end: 1 });
        return res.length ? res[0].getValue({ name: 'internalid' }) : null;
      }
      const res = search.create({
        type: 'transaction',
        filters: [['tranid', 'is', displayId]],
        columns: [search.createColumn({ name: 'internalid' })]
      }).run().getRange({ start: 0, end: 1 });
      return res.length ? res[0].getValue({ name: 'internalid' }) : null;
    } catch (err) {
      log.error({ title: 'portal_files.resolveInternalId failed', details: err });
      return null;
    }
  }

  /**
   * Files attached the normal NetSuite way (Communication > Files on the
   * record itself), found via the same join Communication > Files search
   * uses - not just what's been uploaded through the portal. Best-effort:
   * a join that doesn't apply to this search type is caught, not fatal.
   */
  function listNativeFiles(resource, internalId) {
    if (!internalId) return [];
    const searchType = NATIVE_SEARCH_TYPE[resource] || 'transaction';
    try {
      const filters = searchType === 'transaction'
        ? [['internalid', 'anyof', internalId], 'AND', ['mainline', 'is', 'T']]
        : [['internalid', 'anyof', internalId]];
      const rows = search.create({
        type: searchType,
        filters: filters,
        columns: [
          search.createColumn({ name: 'internalid', join: 'file' }),
          search.createColumn({ name: 'name', join: 'file' }),
          search.createColumn({ name: 'documentsize', join: 'file' }),   // in KB
          search.createColumn({ name: 'filetype', join: 'file' })
        ]
      }).run().getRange({ start: 0, end: 50 });

      const seen = {};
      return rows.map(r => ({
        id: r.getValue({ name: 'internalid', join: 'file' }),
        name: withExt(r.getValue({ name: 'name', join: 'file' }) || 'file', r.getValue({ name: 'filetype', join: 'file' })),
        size: Math.round(parseFloat(r.getValue({ name: 'documentsize', join: 'file' })) * 1024) || 0,
        native: true
      })).filter(f => f.id && !seen[f.id] && (seen[f.id] = true));
    } catch (err) {
      log.error({ title: 'portal_files.listNativeFiles failed: ' + resource, details: err });
      return [];
    }
  }

  /** Everything attached to this record, portal uploads and native alike. */
  function listAttachedFiles(resource, recordId) {
    const portalFiles = listPortalFiles(resource, recordId);
    const internalId = resolveInternalId(resource, recordId);
    const nativeFiles = listNativeFiles(resource, internalId)
      .filter(nf => !portalFiles.some(pf => String(pf.id) === String(nf.id)));
    return portalFiles.concat(nativeFiles);
  }

  /**
   * A lead's or prospect's Attachments list: everything attached except its Compliance Items'
   * documents, which open from its Compliance subtab instead.
   * Other records: everything attached.
   */
  function listRecordFiles(resource, recordId) {
    const all = listAttachedFiles(resource, recordId);
    if ((resource !== 'leads' && resource !== 'prospects') || !all.length) return all;
    const docs = complianceDocIds(resource, recordId);
    return all.filter(f => !docs[String(f.id)]);
  }

  /** File ids of a lead's, prospect's or customer's Compliance Items' Documents ({ id: true }). */
  function complianceDocIds(resource, recordId) {
    const docs = {};
    if (resource !== 'leads' && resource !== 'prospects' && resource !== 'customers') return docs;
    try {
      const internalId = resolveInternalId(resource, recordId);
      if (internalId) {
        search.create({
          type: 'customrecord_itbs_ins_compliance',
          filters: [['custrecord7', 'anyof', internalId], 'AND', ['isinactive', 'is', 'F']],
          columns: [search.createColumn({ name: 'custrecord31' })]
        }).run().getRange({ start: 0, end: 200 }).forEach(r => { const f = r.getValue({ name: 'custrecord31' }); if (f) docs[String(f)] = true; });
      }
    } catch (err) {
      log.error({ title: 'portal_files compliance documents', details: err });
    }
    return docs;
  }

  /**
   * Load one attached file's content as a data URI (portal users have no
   * NetSuite UI session, so a plain media.nl URL would just redirect them
   * to a login page). Throws if the file isn't actually attached to this
   * record, or is over the preview size cap.
   */
  function getFile(resource, recordId, fileId) {
    // An attached file, or the Document of one of this record's Compliance Items
    // (those are kept in the item's Document field, not always attached to the record).
    const match = listAttachedFiles(resource, recordId).find(f => String(f.id) === String(fileId)) ||
      (complianceDocIds(resource, recordId)[String(fileId)] ? { id: fileId, name: '' } : null);
    if (!match) throw new Error('This file is not attached to the requested record.');

    const fileObj = file.load({ id: fileId });
    if (!match.name) match.name = fileObj.name;
    if (fileObj.size > MAX_FILE_BYTES) throw new Error('File is too large to preview in the portal.');

    const shownName = withExt(match.name || fileObj.name, fileObj.fileType);
    const mime = mimeFor(shownName);
    // getContents() returns base64 for binary file types and plain text for
    // text types - normalize both to base64 for the data: URI.
    const TEXT_TYPES = [file.Type.PLAINTEXT, file.Type.CSV, file.Type.HTMLDOC, file.Type.JAVASCRIPT, file.Type.JSON, file.Type.STYLESHEET, file.Type.XMLDOC];
    let base64 = fileObj.getContents() || '';
    if (TEXT_TYPES.indexOf(fileObj.fileType) !== -1) {
      base64 = encode.convert({ string: base64, inputEncoding: encode.Encoding.UTF_8, outputEncoding: encode.Encoding.BASE_64 });
    }

    return { id: fileId, name: shownName, mime, dataUri: 'data:' + mime + ';base64,' + base64 };
  }

  /**
   * Save a new attachment. dataUri is exactly what the browser's
   * FileReader.readAsDataURL() produces - "data:<mime>;base64,<data>".
   */
  function uploadFile(resource, recordId, name, dataUri) {
    const cleanName = String(name || 'file').replace(/[\\/]/g, '_');
    const commaIdx = String(dataUri || '').indexOf(',');
    if (commaIdx === -1) throw new Error('Malformed file data.');
    const base64 = dataUri.slice(commaIdx + 1);

    // Rough check before NetSuite's own limit rejects it less clearly -
    // base64 runs about 4/3 the size of the original bytes.
    if (base64.length * 0.75 > MAX_FILE_BYTES) throw new Error('File is too large (8MB max).');

    if (!SUBFOLDER_NAME[resource]) throw new Error('Attachments are not available for this record type.');
    // The record must exist before anything is saved against it.
    const internalId = resolveInternalId(resource, recordId);
    if (!internalId) throw new Error('Record ' + recordId + ' was not found in NetSuite.');

    // Anything else (webp, zip, msg...) is kept as binary: saving it as plain
    // text would corrupt it.
    const fileTypeName = FILE_TYPE_BY_EXT[extOf(cleanName).toLowerCase()] || 'MISCBINARY';
    const newFile = file.create({
      name: prefixFor(resource, recordId) + cleanName,
      fileType: file.Type[fileTypeName],
      contents: base64,
      encoding: file.Encoding.BASE64,
      folder: subfolderId(resource, true),
      isOnline: false
    });
    const id = newFile.save();

    // Also attach it to the NetSuite record (Communication > Files). Best
    // effort: the file is already saved and listed by the portal either way.
    // Leads and prospects are customer records underneath: if NetSuite won't
    // attach to the stage type, attach to the customer record instead.
    let attached = false;
    const targets = [ATTACH_TO_TYPE[resource]].concat(resource === 'leads' || resource === 'prospects' ? ['customer'] : []);
    for (let i = 0; i < targets.length && !attached; i++) {
      try {
        record.attach({ record: { type: 'file', id: id }, to: { type: targets[i], id: internalId } });
        attached = true;
      } catch (err) {
        log.error({ title: 'portal_files.uploadFile attach to ' + targets[i] + ' failed', details: err });
      }
    }
    return { id, name: cleanName, size: base64.length * 0.75, attached };
  }

  return { listAttachedFiles, listRecordFiles, getFile, uploadFile };
});
