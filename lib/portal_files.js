/**
 * Record attachments for the portal - list, preview and upload files
 * attached to a lead/prospect/opportunity/quotation. Stored under one
 * File Cabinet folder (Portal Attachments, internal id below - Setup >
 * File Cabinet if this ever needs to move) and named
 * "<resource>_<sanitizedId>_<originalName>", so the association doesn't
 * need a custom record of its own to track it.
 *
 * Files never leave this module unvalidated: getFile() always re-checks
 * that the requested file is actually in this record's own attachment
 * list before loading it, so a caller can't read an arbitrary file id.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['N/file', 'N/search', 'N/encode', 'N/log'], (file, search, encode, log) => {

  const ATTACH_FOLDER_ID = 403509;
  const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8MB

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
    doc: 'WORD', docx: 'WORD', xls: 'EXCEL', xlsx: 'EXCEL'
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

  function mimeFor(name) {
    return MIME_BY_EXT[extOf(name).toLowerCase()] || 'application/octet-stream';
  }

  /** Files uploaded through the portal itself, under ATTACH_FOLDER_ID. */
  function listPortalFiles(resource, recordId) {
    const prefix = prefixFor(resource, recordId);
    try {
      const results = search.create({
        type: 'file',
        filters: [['folder', 'anyof', ATTACH_FOLDER_ID], 'AND', ['name', 'startswith', prefix]],
        columns: [
          search.createColumn({ name: 'internalid', sort: search.Sort.DESC }),
          search.createColumn({ name: 'name' }),
          search.createColumn({ name: 'filesize' })
        ]
      }).run().getRange({ start: 0, end: 50 });

      return results.map(r => {
        const rawName = r.getValue({ name: 'name' }) || '';
        return {
          id: r.getValue({ name: 'internalid' }),
          name: rawName.indexOf(prefix) === 0 ? rawName.slice(prefix.length) : rawName,
          size: Number(r.getValue({ name: 'filesize' })) || 0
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
    opportunities: 'transaction', quotations: 'transaction',
    leads: 'customer', prospects: 'customer'
  };
  const NATIVE_STAGE = { leads: 'LEAD', prospects: 'PROSPECT' };

  /**
   * The portal's own display id ("OPP/SIB/4769", "LEAD/SIB/3567", ...)
   * isn't a real NetSuite identifier - resolve it back to the record's
   * actual internal id, needed to look up natively-attached files.
   */
  function resolveInternalId(resource, displayId) {
    try {
      if (NATIVE_STAGE[resource]) {
        const entityId = String(displayId).replace(/^(LEAD|PRO)\/SIB\//, '');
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
          search.createColumn({ name: 'name', join: 'file' })
        ]
      }).run().getRange({ start: 0, end: 50 });

      const seen = {};
      return rows.map(r => ({
        id: r.getValue({ name: 'internalid', join: 'file' }),
        name: r.getValue({ name: 'name', join: 'file' }) || 'file',
        size: 0,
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
   * Load one attached file's content as a data URI (portal users have no
   * NetSuite UI session, so a plain media.nl URL would just redirect them
   * to a login page). Throws if the file isn't actually attached to this
   * record, or is over the preview size cap.
   */
  function getFile(resource, recordId, fileId) {
    const match = listAttachedFiles(resource, recordId).find(f => String(f.id) === String(fileId));
    if (!match) throw new Error('This file is not attached to the requested record.');

    const fileObj = file.load({ id: fileId });
    if (fileObj.size > MAX_FILE_BYTES) throw new Error('File is too large to preview in the portal.');

    const mime = mimeFor(fileObj.name);
    // getContents() returns base64 for binary file types and plain text for
    // text types - normalize both to base64 for the data: URI.
    const TEXT_TYPES = [file.Type.PLAINTEXT, file.Type.CSV, file.Type.HTMLDOC, file.Type.JAVASCRIPT, file.Type.JSON, file.Type.STYLESHEET, file.Type.XMLDOC];
    let base64 = fileObj.getContents() || '';
    if (TEXT_TYPES.indexOf(fileObj.fileType) !== -1) {
      base64 = encode.convert({ string: base64, inputEncoding: encode.Encoding.UTF_8, outputEncoding: encode.Encoding.BASE_64 });
    }

    return { id: fileId, name: match.name, mime, dataUri: 'data:' + mime + ';base64,' + base64 };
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

    const fileTypeName = FILE_TYPE_BY_EXT[extOf(cleanName).toLowerCase()] || 'PLAINTEXT';
    const newFile = file.create({
      name: prefixFor(resource, recordId) + cleanName,
      fileType: file.Type[fileTypeName],
      contents: base64,
      encoding: file.Encoding.BASE64,
      folder: ATTACH_FOLDER_ID,
      isOnline: false
    });
    const id = newFile.save();
    return { id, name: cleanName, size: newFile.size || 0 };
  }

  return { listAttachedFiles, getFile, uploadFile };
});
