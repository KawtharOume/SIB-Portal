/**
 * Ask AI - the portal's assistant, on every screen.
 *
 * Built the same way as the Omnicane procurement portal's AI agent
 * (askPortalAgent in OMN-Procurement-Portal/omn/classes.js):
 *   1. find the NetSuite records the question is about - the record on
 *      screen, record numbers typed in the question, what the question asks
 *      for (open invoices, pending placing orders, expiring policies...) and
 *      client names;
 *   2. hand those records to NetSuite's own LLM (N/llm) as the only facts it
 *      may use, and ask for a short answer in JSON;
 *   3. return the answer with links that open each record in the portal.
 * With no model available (feature off, free usage used up) it still answers,
 * by listing the records it found.
 *
 * Every lookup goes through portal_data.listResource / getResource with the
 * user's portal role, so Ask AI only ever sees records the user could open
 * in the portal themselves.
 *
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define(['require', 'N/log', './portal_data', './portal_perms', './portal_records'], (require, log, portalData, perms, portalRecords) => {

  const SINGULAR = {
    leads: 'Lead', prospects: 'Prospect', customers: 'Customer', opportunities: 'Opportunity',
    specs: 'Specification slip', quotations: 'Quotation', cra: 'Risk assessment', placing: 'Placing order',
    bills: 'Vendor bill', policies: 'Policy', invoices: 'Customer invoice', payments: 'Payment',
    endorsements: 'Endorsement', claims: 'Claim'
  };
  const MAX_REFS = 30;

  // What a question is about -> which portal list to look in.
  const TOPICS = [
    { re: /\blead/, type: 'leads' },
    { re: /prospect|\bcif\b/, type: 'prospects' },
    { re: /customer|client/, type: 'customers' },
    { re: /opportunit|pipeline|deal/, type: 'opportunities' },
    { re: /spec(ification)?s?\b|slip/, type: 'specs' },
    { re: /quot/, type: 'quotations' },
    { re: /\bcra\b|risk/, type: 'cra' },
    { re: /placing|\border/, type: 'placing' },
    { re: /vendor bill|insurer bill|\bbills?\b/, type: 'bills' },
    { re: /polic|renew|expir/, type: 'policies' },
    { re: /invoice|unpaid|outstanding|overdue|owe/, type: 'invoices' },
    { re: /payment|\bpaid\b|receipt/, type: 'payments' },
    { re: /endorse/, type: 'endorsements' },
    { re: /claim/, type: 'claims' }
  ];

  const STOP = new Set(('what which when where show list find give with from this that have does about there their ' +
    'many much last year month week today status open please tell need could would should into they them over ' +
    'summarise summarize summary record records latest recent newest pending approval approve waiting expiring ' +
    'renewal renewals overdue unpaid outstanding total value biggest largest top new created due next days ' +
    'lead leads prospect prospects customer customers client clients opportunity opportunities quotation quotations ' +
    'quote quotes policy policies invoice invoices payment payments claim claims endorsement endorsements bill bills ' +
    'placing order orders slip slips spec specs risk assessment').split(' '));

  const iso = d => d.toISOString().slice(0, 10);
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
  const parseDay = v => {
    if (!v) return null;
    const s = String(v);
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // NetSuite d/m/yyyy
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  };

  /** Date range the question mentions, as list filters. */
  function dateRange(ql) {
    const now = new Date();
    if (/\btoday\b/.test(ql)) return { from: iso(now), to: iso(now) };
    if (/this week|last 7 days|past week/.test(ql)) return { from: daysAgo(7), to: iso(now) };
    if (/this month/.test(ql)) return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
    if (/last month/.test(ql)) return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
    if (/this year|\bytd\b|year to date/.test(ql)) return { from: now.getFullYear() + '-01-01', to: iso(now) };
    if (/last 30 days|past 30 days|this past month/.test(ql)) return { from: daysAgo(30), to: iso(now) };
    return {};
  }

  /** A line-table cell as text ({money: n} cells become numbers). */
  const cell = c => {
    if (c === null || c === undefined) return '';
    if (typeof c === 'object') return c.money !== undefined ? String(c.money) : String(c.text || c.label || '').slice(0, 80);
    return String(c).slice(0, 80);
  };

  /** Short, model-friendly facts for one portal row. */
  function rowFacts(type, row) {
    const out = {};
    Object.keys(row || {}).forEach(k => {
      if (k === 'nsid' || k === 'id') return;
      const v = row[k];
      if (v === null || v === undefined || v === '' || v === '-') return;
      out[k] = typeof v === 'string' ? v.slice(0, 160) : v;
    });
    return out;
  }

  function retrieve(payload, p) {
    const q = String(payload.question || '').slice(0, 500);
    const ql = q.toLowerCase();
    const refs = [];
    const seen = {};
    const notes = [];
    const canView = t => SINGULAR[t] && perms.can(p, 'view', t);
    const add = (type, row, extra) => {
      if (!row || !row.id) return null;
      const k = type + '|' + row.id;
      if (seen[k]) { if (extra && extra.onScreen) seen[k].onScreen = true; return seen[k]; }
      if (refs.length >= MAX_REFS) return null;
      const r = Object.assign({ ref: 'R' + (refs.length + 1), type, kind: SINGULAR[type], id: row.id, facts: rowFacts(type, row) }, extra || {});
      seen[k] = r; refs.push(r);
      return r;
    };
    const list = (type, filters, size) => {
      if (!canView(type)) return [];
      try { return (portalData.listResource(type, 1, size || 10, filters || {}, p) || { rows: [] }).rows; }
      catch (e) { log.error({ title: 'portal_ai list ' + type, details: e }); return []; }
    };
    const one = (type, id) => {
      if (!canView(type)) return null;
      try { return portalData.getResource(type, id, p); } catch (e) { return null; }
    };

    // 1. The record on screen, with its full detail (fields, lines, related).
    let screen = null;
    if (payload.resource && payload.id && canView(payload.resource)) {
      const row = one(payload.resource, String(payload.id));
      if (row) {
        const r = add(payload.resource, row, { onScreen: true });
        try {
          const det = portalRecords.getRecord(payload.resource, row);
          screen = {
            ref: r && r.ref, kind: SINGULAR[payload.resource], id: row.id,
            fields: (det.groups || []).map(g => ({
              section: g.title,
              fields: (g.fields || []).filter(f => f.value !== '' && f.value !== null && f.value !== undefined && f.value !== '-')
                .slice(0, 25).map(f => f.label + ': ' + cell(f.value))
            })),
            summary: (det.summary || []).map(s => s[0] + ': ' + s[1]),
            lines: (det.subs || []).slice(0, 4).map(s => ({
              title: s.title, cols: s.cols,
              rows: (s.rows || []).slice(0, 12).map(rr => (Array.isArray(rr) ? rr : []).map(cell))
            }))
          };
        } catch (e) { log.error({ title: 'portal_ai screen detail', details: e }); }
      }
    }

    // 2. Record numbers typed in the question (LEAD/SIB/12, POL/SIB/512, ...).
    const nums = (q.match(/\b[A-Za-z]{2,6}\/[A-Za-z0-9\/\-]+|\b\d{3,}\b/g) || []).slice(0, 3);
    nums.forEach(n => {
      const want = n.toUpperCase();
      let found = false;
      if (want.indexOf('/') !== -1) {
        Object.keys(SINGULAR).forEach(t => {
          if (found) return;
          const row = one(t, want);
          if (row) { add(t, row); found = true; }
        });
      }
      if (!found) {
        ['policies', 'invoices', 'opportunities', 'quotations', 'placing', 'claims'].forEach(t =>
          list(t, { q: want }, 3).forEach(row => add(t, row)));
      }
    });

    // 3. What the question asks for.
    const has = re => re.test(ql);
    const range = dateRange(ql);
    const topics = TOPICS.filter(x => x.re.test(ql)).map(x => x.type).filter((t, i, a) => a.indexOf(t) === i);

    if (has(/approv/) && canView('placing')) {
      try {
        portalData.pendingApprovals(p).slice(0, 10).forEach(row => add('placing', row));
        notes.push('Placing orders waiting for approval (up to 10).');
      } catch (e) { log.error({ title: 'portal_ai approvals', details: e }); }
    }
    if (has(/unpaid|outstanding|overdue|owe|balance/) && canView('invoices')) {
      const today = new Date();
      const rows = list('invoices', range, 60).filter(r => Number(r.balance) > 0 &&
        (!has(/overdue/) || ((parseDay(r.due) || today) < today)));
      rows.slice(0, 10).forEach(row => add('invoices', row));
      notes.push((has(/overdue/) ? 'Overdue' : 'Unpaid') + ' customer invoices: ' + rows.length + ' among the newest 60' + (rows.length > 10 ? ', 10 shown' : '') + '.');
    }
    if (has(/expir|renew|due for renewal/) && canView('policies')) {
      const today = new Date();
      const horizon = new Date(); horizon.setDate(horizon.getDate() + (has(/this month|30 days/) ? 30 : 60));
      const rows = list('policies', {}, 100).filter(r => {
        const to = parseDay(r.to);
        return to && to >= today && to <= horizon && r.status !== 'Cancelled';
      }).sort((a, b) => parseDay(a.to) - parseDay(b.to));
      rows.slice(0, 10).forEach(row => add('policies', row));
      notes.push('Policies ending in the next ' + (has(/this month|30 days/) ? 30 : 60) + ' days (from the newest 100): ' + rows.length + '.');
    }

    // Named client/insurer words left in the question.
    const words = ql.replace(/[^a-z0-9 \-\.&']/g, ' ').split(/\s+/)
      .filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)).slice(0, 4);
    const name = words.join(' ');

    // Lists for each topic the question names (newest first, within any date range).
    topics.slice(0, 3).forEach(t => {
      if ((t === 'invoices' && has(/unpaid|outstanding|overdue|owe/)) || (t === 'policies' && has(/expir|renew/))) return;
      if (t === 'placing' && has(/approv/)) return;
      const filters = Object.assign({}, range);
      if (name) filters.q = name;
      let rows = list(t, filters, 10);
      if (!rows.length && name) rows = list(t, range, 10); // name may not be a client: list the type instead
      rows.forEach(row => add(t, row));
      notes.push(SINGULAR[t] + ' list' + (filters.q && rows.length ? ' matching "' + name + '"' : '') +
        (range.from ? ' from ' + range.from + ' to ' + range.to : '') + ': newest ' + rows.length + ' shown' + (rows.length === 10 ? ' (there may be more)' : '') + '.');
    });

    // 4. No topic or record found yet: look the words up as a client name.
    if (!refs.length && name) {
      ['customers', 'prospects', 'leads'].forEach(t => list(t, { q: name }, 3).forEach(row => add(t, row)));
      const client = refs.filter(r => ['customers', 'prospects', 'leads'].indexOf(r.type) !== -1)[0];
      if (client) {
        ['policies', 'opportunities', 'invoices', 'claims'].forEach(t => list(t, { q: client.facts.name || name }, 4).forEach(row => add(t, row)));
        notes.push('Records for ' + (client.facts.name || name) + '.');
      }
    }
    return { refs, notes, screen };
  }

  /** NetSuite's generative AI (N/llm). Loaded on demand so the portal still runs where it is not available. */
  function runLlm(prompt) {
    let llm = null;
    try { require(['N/llm'], m => { llm = m; }); } catch (e) { llm = null; }
    if (!llm) return { text: '', error: 'N/llm is not available in this account.' };
    const tries = [
      () => llm.generateText({ prompt, modelParameters: { maxTokens: 900, temperature: 0.1 } }),
      () => llm.generateText({ prompt })
    ];
    const errors = [];
    for (let i = 0; i < tries.length; i++) {
      try {
        const r = tries[i]();
        const text = r && (typeof r === 'string' ? r : r.text);
        if (text) return { text: String(text) };
      } catch (e) {
        errors.push((e && e.name ? e.name + ': ' : '') + ((e && e.message) || e));
        if (e && /USAGE_LIMIT/i.test(String(e.name || e.message))) break;
      }
    }
    log.error({ title: 'portal_ai N/llm failed', details: errors });
    return { text: '', error: errors.join(' | ') };
  }

  function parseJson(text) {
    try { return JSON.parse(text); } catch (e) {
      const m = String(text || '').match(/\{[\s\S]*\}/);
      if (m) { try { return JSON.parse(m[0]); } catch (e2) { /* fall through */ } }
    }
    return null;
  }

  const money = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /** Answer from the records alone, when no model is available. */
  function recordsAnswer(data) {
    if (!data.refs.length) {
      return 'I could not find records matching that question. Try a record number (for example POL/SIB/512), a client name, ' +
        'or ask about open invoices, policies due for renewal, or placing orders waiting for approval.';
    }
    const lines = data.refs.slice(0, 10).map(r => {
      const f = r.facts || {};
      const amt = f.premium || f.amount || f.balance || f.net;
      return '- ' + r.kind + ' ' + r.id + (f.name ? ' · ' + f.name : '') + (f.status ? ' · ' + f.status : '') + (amt ? ' · MUR ' + money(amt) : '');
    });
    return 'Here is what I found in NetSuite' + (data.notes.length ? ' - ' + data.notes.join(' ').replace(/\.$/, '') : '') + ':\n' + lines.join('\n');
  }

  /**
   * @param {Object} payload {question, screen, resource, id, history:[{role,text}]}
   * @param {Object} p portal_perms.forUser
   * @param {Object} user {id, name}
   */
  /*
   * A general question (how-to, insurance term, writing help, anything not
   * about specific records): no record lookups, the model answers from its
   * own knowledge and the portal guide below.
   */
  const DATA_WORDS = /\b(my|our|we|show|list|find|which|unpaid|outstanding|overdue|pending|waiting|due|renew\w*|expir\w*|open|latest|recent|newest|today|this (week|month|year)|last (week|month)|how many|total|status of|for (client|customer))\b/;
  function isGeneral(q, payload) {
    const ql = q.toLowerCase();
    if (/\b[A-Za-z]{2,6}\/[A-Za-z0-9\/\-]+|\b\d{3,}\b/.test(q)) return false; // a record number
    if (payload.resource && payload.id && /\b(this|it|its|here)\b/.test(ql)) return false; // about the record on screen
    if (DATA_WORDS.test(ql)) return false;
    return /^(what is|what's|what does|what do|what are the (steps|types|differences?)|how (do|can|should|to|does|is)|explain|why|define|difference|meaning|tell me about (a|an|the) |can you (help|explain|write|draft)|help me|write|draft|translate|summari[sz]e (this|the following)|hi\b|hello|hey|thanks|thank you|who are you)/.test(ql)
      || ql.split(/\s+/).length > 15; // a long message (a text to rewrite, a scenario) - no data words, checked above
  }

  // How the portal works - lets Ask AI answer "how do I..." questions.
  const PORTAL_GUIDE = [
    'Flow of a deal: Lead -> Opportunity -> Specification slip (sent to insurers for quotes) -> Quotation to the client -> Client Risk Assessment (CRA) and CIF (prospect becomes customer) -> Placing order to the chosen insurer (needs approval) -> Vendor bill from the insurer -> Policy -> Customer invoice -> Payment. After that: Endorsements (changes to a policy) and Claims.',
    'Sidebar: Dashboard, Approvals, Pipeline (Leads, Opportunities, Vehicles Insured, Specification Slips, Quotations, Risk Assessment, Prospects / CIF, Customers), Placement (Placing Orders, Vendor Bills, Policies), Finance (Customer Invoices, Payments), Servicing (Endorsements, Claims), Audit Trail, Roles & Permissions.',
    'Lists: search box, filters (date, status, sales rep, insurer, class, Motor / Non-Motor), saved views, Export to Excel. Lists open on the last 30 days; clear the date filter to see older records.',
    'Create: the New button at the top of a list (e.g. New lead, New prospect, New customer, New opportunity, New specification slip).',
    'Record page: the "Next step" box at the top runs the next NetSuite step (e.g. create the opportunity, specification slip, quotation, placing order), then opens the new record. Edit opens the form. Print and Email sit in the record header when the record has a printout. Notes, calls, tasks and emails are on the Communication tab. Attachments can be uploaded on leads, prospects, opportunities and quotations. The History tab shows every change.',
    'Approvals: placing orders waiting for approval are on the Approvals screen; approvers approve or reject there.',
    'Vehicles Insured: added from an opportunity (Motor). Cover details and fleet details are on specification slips and endorsements.',
    'What each user can see and do comes from their SIB Portal Role in NetSuite (own / team / all records). An administrator changes it in NetSuite.'
  ].join('\n');

  function ask(payload, p, user) {
    const question = String(payload.question || '').trim().slice(0, 500);
    if (!question) throw new Error('Please type a question.');
    const general = isGeneral(question, payload);
    const data = general ? { refs: [], notes: [], screen: null } : retrieve(payload, p);
    const facts = data.refs.map(r => Object.assign({ ref: r.ref, kind: r.kind, number: r.id, onScreen: !!r.onScreen }, r.facts));
    const history = (Array.isArray(payload.history) ? payload.history : []).slice(-6)
      .map(h => (h.role === 'user' ? 'User: ' : 'Assistant: ') + String(h.text || '').slice(0, 400)).join('\n');
    const prompt = [
      'You are "Ask AI", the assistant inside the Safelane Insurance Brokers (SIB) operations portal, which runs on Oracle NetSuite. SIB is an insurance broker in Mauritius.',
      'The portal covers the broking cycle: leads, prospects, customers, opportunities, specification slips, quotations, client risk assessments (CRA), placing orders to insurers, vendor bills, policies, customer invoices, payments, endorsements and claims.',
      'You can answer two kinds of question:',
      '1. Questions about SIB\'s own data (clients, policies, invoices, claims...). For these use ONLY the facts below. If they do not contain the answer, say what you could not find and suggest which portal screen to look at. Never invent record numbers, names, amounts, dates or statuses.',
      '2. General questions: how to do something in the portal (use the portal guide), insurance and broking terms and practice, NetSuite, business writing (drafting an email or note to a client), or any everyday question. Answer these helpfully from your own knowledge, like a knowledgeable colleague. Do not claim anything about specific SIB records unless it is in the facts.',
      'Answer in plain, friendly business English, normally under about 150 words (longer only for a draft the user asked for). Use short bullet lines (starting with "- ") for lists or steps.',
      'Refer to records by their number (e.g. POL/SIB/512). Amounts are in MUR unless stated; use thousands separators.',
      'Return only JSON: {"answer":"...","refs":["R1","R2"],"followUps":["short follow-up question"]}. "refs" lists the facts you used, most relevant first (max 8); empty for a general answer. Up to 3 followUps the user could ask next.',
      'Portal guide:\n' + PORTAL_GUIDE,
      'User: ' + ((user && user.name) || 'portal user') + '. Today: ' + iso(new Date()) + '.',
      'Current screen: ' + String(payload.screen || 'home') + (payload.resource ? ' (' + payload.resource + (payload.id ? ' ' + payload.id : '') + ')' : ''),
      data.screen ? 'Record on screen:\n' + JSON.stringify(data.screen).slice(0, 6000) : '',
      history ? 'Conversation so far:\n' + history : '',
      'Facts:\n' + JSON.stringify({ facts, notes: data.notes }).slice(0, 12000),
      'Question: ' + question
    ].filter(Boolean).join('\n\n');

    const out = runLlm(prompt);
    const parsed = out.text ? parseJson(out.text) : null;
    let answer = parsed && parsed.answer ? String(parsed.answer) : '';
    if (!answer && out.text && !parsed) answer = out.text.trim(); // model ignored the JSON format
    let used = parsed && Array.isArray(parsed.refs) ? parsed.refs.map(String) : [];
    if (!answer && general) {
      answer = 'General questions need NetSuite AI, which is not available right now (it may be switched off, or this month\'s free AI usage is used up). ' +
        'I can still look up records: try a record number, a client name, or ask about unpaid invoices, policies due for renewal or placing orders waiting for approval.';
    }
    if (!answer) answer = recordsAnswer(data);
    if (!used.length) used = data.refs.slice(0, 8).map(r => r.ref);
    const byRef = {};
    data.refs.forEach(r => { byRef[r.ref] = r; });
    const links = used.map(k => byRef[k]).filter(Boolean).slice(0, 8)
      .map(r => ({ type: r.type, id: r.id, kind: r.kind, label: r.id + (r.facts.name ? ' · ' + r.facts.name : ''), status: r.facts.status || '' }));
    return {
      answer,
      links,
      followUps: (parsed && Array.isArray(parsed.followUps) ? parsed.followUps : []).slice(0, 3).map(String),
      source: out.text ? 'NetSuite AI' : (general ? 'unavailable' : 'records')
    };
  }

  return { ask };
});
