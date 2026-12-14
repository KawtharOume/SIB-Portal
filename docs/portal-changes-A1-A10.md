# SIB Portal — Part A changes (A1–A10): what changed and how to test it

Status: **local only.** Nothing is committed, pushed or uploaded to the File Cabinet. Once you say "clear", I commit, push, back up the live File Cabinet files and upload these.

---

## 0. Read this first

### 0.1 The live File Cabinet had moved ahead of git
The scripts in NetSuite had work that git didn't: Vehicle Insured, opportunity edit, opportunity filters, and `lib/portal_opportunity.js` / `lib/portal_vehicle.js`. I merged that live work into the repo first. Then I made the A1–A10 changes on top. Uploading this version keeps everything that is live today.

### 0.2 Files

| File | Status | What it is |
|---|---|---|
| `suitelet/itbs_sl_portal_data.js` | rewritten | Every op the page calls, each one checking permissions and writing to the audit log |
| `suitelet/itbs_sl_portal_index.js`, `lib/itbs_sl_portal_index.js` | changed | Bootstrap now carries `user.perms` (the role's rights) |
| `lib/portal_data.js` | rewritten | All 13 lists with server-side filters, scope and paging; one row by number; filter options; approval queue |
| `lib/portal_perms.js` | **new** | Reads the SIB Portal Role, decides view/create/edit/special rights and the own/team/all scope |
| `lib/portal_records.js` | **new** | Full record page: header fields, lines, related records, NetSuite link |
| `lib/portal_actions.js` | **new** | Next step per record type, and the NetSuite step behind each one |
| `lib/portal_validation.js` | **new** | Server-side copies of the client-script checks |
| `lib/portal_history.js` | **new** | Audit trail screen and per-record history (portal log plus NetSuite system notes) |
| `lib/portal_docs.js` | **new** | Print (PDF), email with the PDF saved on the record, notes/calls/tasks |
| `lib/portal_opportunity.js`, `lib/portal_vehicle.js` | new in git (already live) | Copied from the File Cabinet |
| `lib/portal_files.js`, `lib/portal_leads.js` | changed (merge) | Live versions merged in |
| `ui/portal.html` | changed | Front end for all of the above |

All new `lib/*.js` files must be uploaded with the Suitelets. Otherwise the Suitelet fails to load.

### 0.3 NetSuite setup before testing
1. **Upload** every file above to the same folders as today (`…/sib-portal/lib`, `…/suitelet`, `…/ui`).
2. **Placing-order approve/reject (A1, A6):** on the *data* Suitelet deployment, add three optional script parameters (Free-Form Text):
   - `custscript_itbs_portal_po_workflow`: the SIB placing-order approval workflow (internal id or script id)
   - `custscript_itbs_portal_po_wf_approve`: that workflow's **Approve** button action id
   - `custscript_itbs_portal_po_wf_reject`: its **Reject** button action id

   Without them, Approve/Reject shows a clear error: "approval workflow is not set on the deployment". Nothing else is affected.
3. **Roles (A7):** the role record `customrecord_itbs_smp_role` is used as it is. Optionally, add checkboxes to switch off create/edit per type: `custrecord_itbs_<type>_create` and `custrecord_itbs_<type>_edit`. Here `<type>` is lead, opportunity, spec_slip, quotation, risk_assessment, placing_order, vendor_bill, policy, invoice, payment, endorsement or claim. You can also add `custrecord_itbs_set_slip_won`, `custrecord_itbs_approve_cra`, `custrecord_itbs_issue_policy`, `custrecord_itbs_accept_payment`, `custrecord_itbs_manage_roles` and `custrecord_itbs_reports`. Each field is used if it exists; if not, a sensible default applies (see A7).
4. **The sandbox has no recent data.** Lists now open on the **last 30 days** (A3). The newest sandbox opportunities are from Aug–Sep 2026, so many lists look empty at first. **Clear the Date filter** (× on the Date pill) to see everything. This is expected.

---

## A1 — `action` op: per-record step, permission check, NetSuite step, audit entry, next record

**Changed**
- New op `action` in the data Suitelet → `lib/portal_actions.js`. The browser sends `{resource, id (the number shown, e.g. EST/SIB/3704), action, input}`. The server then:
  1. reads your role (`portal_perms`) and refuses if you can't take that step;
  2. finds the record **by its number, within your scope** (`portal_data.getResource`). The browser never sends an internal id;
  3. runs the NetSuite step;
  4. writes an audit entry with your name, on success **and** on failure;
  5. returns `{message, nextType, nextId}`, and the page opens the new record.
- Next step per type (only shown if your role allows it):

| Record | Step | What NetSuite does |
|---|---|---|
| Lead | Convert to Opportunity (asks title, line, policy class, expected close) | Creates the opportunity; the lead becomes a prospect |
| Opportunity | Create Specification (asks insurer, sum insured, premium) | Creates the spec slip with the header, lines and first vehicle copied |
| Spec slip | Set Status Won / Create Quotation | Sets Won (insurer required) / creates the estimate (refuses a duplicate) |
| Quotation | Create Placing Order | Same logic as the ITBS button (see A6) |
| Placing order (pending) | Approve / Reject (asks reason) | Triggers the approval workflow; the reject reason is saved as a note |
| Placing order (approved) | Create Vendor Bill | Transforms the PO into a bill |
| Vendor bill | Issue Policy | **Opens NetSuite** (see flag F2) |
| Policy | Create Customer Invoice | **Opens NetSuite** (see flag F2) |
| Invoice (balance > 0) | Accept Payment (asks amount, reference) | Transforms the invoice into a customer payment |
| Risk assessment (pending) | Approve / Reject (asks reason) | Sets the CRA status |

**Test**
1. Sign in as **SIB Operating Manager**. Clear the Date filter on Quotations and open a quotation with no placing order.
2. The **Next step** bar shows *Create Placing Order*. Click it and confirm.
3. Expect the message "Placing order PO/SIB/… created", and the page opens the new PO.
4. In NetSuite, open the PO. It has the right form, insurer and lines. The quotation's *Placing Order Ref* points to it.
5. **Audit trail** (sidebar) shows the entry with your name and *Success*.
6. Sign in as **SIB CSO** and open the same quotation. The button is gone, because CSO can't create placing orders unless the role allows it.
7. Failure path: try *Set Status Won* on a spec slip with no insurer. You get NetSuite's message, and the Audit trail shows a *Failure* row.

## A2 — Real data for the remaining 9 lists (subsidiary 11)

**Changed**
- `lib/portal_data.js` now serves all 13 lists from SuiteQL, always filtered to **subsidiary 11 (SIB)**: leads, prospects, opportunities, specs, quotations, CRA, placing orders, vendor bills, policies, invoices, payments, endorsements and claims. All 13 queries were run against the sandbox.
- `portal.html`: every list is paged 25 at a time from NetSuite. The "Sample data" banner no longer appears in live mode.

**Test**
1. Open each list in the sidebar. Each shows rows (clear the Date filter if empty) and *Previous / Next* paging.
2. Pick any row and find it in NetSuite. The number, client, status and amount match, and it belongs to SIB (subsidiary 11).
3. Check that no non-SIB record appears: search a number you know is in another subsidiary. You get no result.

## A3 — Search, date range and filters run in NetSuite; default last 30 days; options from NetSuite

**Changed**
- Every list has a filter bar: **Search** box, **Date** range (with *Last 30 / 90 days*), **Status**, **Sales rep**, **Insurer**, **Policy class**, and **Line** / **Department** / **Exp. close** where they apply. A filter with nothing to offer for that list is hidden.
- Filters go to NetSuite as **SuiteQL bind parameters** (never pasted into the SQL), and the page is re-read from page 1.
- Filter options come from NetSuite through the new op `filterOptions` (distinct values in subsidiary 11).
- Live lists open on the last 30 days. The demo opens unfiltered.

**Test**
1. Open Policies. The Date pill reads today−30 → today.
2. Type part of a client name in Search. After a short pause the list reloads (a single NetSuite request; you can see it in the browser Network tab as `op: list` with `filters.q`).
3. Open **Status**. The values are NetSuite's statuses for that list. Pick one, and only matching rows remain. Pick an insurer too; both apply.
4. Click **Clear all**. Every filter, including the date, is removed and older records appear.
5. Paging keeps the filters: filter, then click *Next*.

## A4 — Full record page from NetSuite (`getRecord`), no made-up values

**Changed**
- New op `getRecord` → `lib/portal_records.js`. It returns the real header fields (NetSuite labels, display text), lines (item lines, bill expenses, payment applications, CRA risk lines, endorsement lines with the difference recomputed) and related records (click a row to open it). It also returns the summary totals and an **Open in NetSuite** link.
- Removed the invented values:
  - "K. Dowlut" as sales rep / assessor
  - expiry "10/09/2026", probability "50%", lead source / created-by
  - fake perils / construction / security text, fake cover lines, fake quotation levy line
  - next approver "A. Ramjeet" and the "500,000" approval limit, "Net 30"
  - "Claims Desk" handler and the fake claim documents
  - sample notifications in live mode

**Test**
1. Open any policy, invoice, vendor bill, placing order and endorsement. Compare each field and line with the same record in NetSuite.
2. Click a linked field (e.g. *Created from*) or a row in a related tab. The linked record opens in the portal.
3. **Open in NetSuite** opens the same record in NetSuite in a new tab.
4. Search the page for "Dowlut", "10/09/2026", "Ramjeet": none appear unless NetSuite really holds that value.

## A5 — Server-side copies of the client-script checks

**Changed** (`lib/portal_validation.js`, run by the server before saving)
- **New lead duplicate check:** name, NIC/passport, BRN, email, last 7 digits of mobile, within subsidiary 11. The portal shows the matches and asks before saving; *Create anyway* saves, and the audit entry notes "possible duplicate confirmed".
- **Spec slip Won** needs an insurer.
- **CRA approve** refuses while any risk line is unscored.
- **Endorsement** differences are recomputed from the lines, and mismatches are shown.
- **Credit memo** must apply to a single invoice (used by the credit-memo step when it's added).

**Test**
1. New lead (Leads › New Lead) with the same mobile number as an existing lead. A *Possible duplicate* dialog lists it with "why" (e.g. *mobile*). Cancel → nothing saved. Retry → *Create anyway* → saved.
2. Set Won on a spec slip with no insurer → refused with a clear message.
3. Approve a CRA with an unscored line → refused, naming the line count.

## A6 — Same logic as the ITBS buttons

**Changed**
- *Create Placing Order* is a line-for-line port of the ITBS button script:
  - form map 321→310, 319→308, 320→309;
  - item 4851 skipped;
  - the related item is used, with rate = amount;
  - `custbody_itbs_placing_orde_ref` written back on the quotation.
- *Create Quotation* / *Create Specification* / *Set Won* follow the ITBS button logic.
- *Approve / Reject* press the **same workflow buttons** as NetSuite (needs the 3 deployment parameters).
- *Print CIF* on a prospect runs the ITBS CIF Suitelets: individual → `_itbs_sl_client_test`, company → `ITBS_SL_Corporate_printout`.

- **Cover details** (spec slips and endorsements) and **Fleet details** (endorsements) are ports of the ITBS pop-ups (`itbs_ue/cs_specification_slip.js`, `_itbs_endorsement_cover_detail_function.js` + `_itbs_ue_updateCoverDetails.js`, `setFleetDetailsFunction.js`), in `lib/portal_covers.js` (ops `coverOptions`, `coverList`, `saveCovers`, `fleetOptions`, `fleetVehicles`, `saveFleet`):
  - Spec slip: pick a Policy Type (filtered by the slip's financial class, form map 290→21, 291→23, 293→16, 294→20, 295→24, 296→19, 330→18) and a Cover Type; add covers with sum insured and premium; edit or remove the ones already there. Saved as Specification Covers lines; a removed cover is made inactive, as NetSuite does.
  - Endorsement: starts from the covers on the policy's spec slip; saved as Endorsement Cover Details lines, and the spec slip is updated the same way `_itbs_ue_updateCoverDetails.js` does (changed covers updated, new ones added, missing ones made inactive). As on NetSuite's create form, an endorsement's covers can be set only once.
  - Fleet: pick one of the endorsement's fleets and a vehicle in it; new sum insured (difference shown), registration, colour, engine number, cubic capacity (whole number), sold. Saved as an Endorsement Fleet Details line.
  - NetSuite shows these only while creating the record. The portal creates spec slips without covers, so the buttons are on the saved record's page (header: *Cover details*, *Fleet details*), shown to roles that can edit the type. The record page has a **Cover details** table.

**Test**
1. Create a placing order from a quotation in the portal. Create another from a similar quotation with the ITBS button in NetSuite. Compare the two POs: form, lines, vendor and the quotation's ref field.
2. Approve a pending PO in the portal. In NetSuite the PO's approval status and workflow history show the approval.
3. Print on a prospect (individual and company): the PDF matches the CIF from the NetSuite button.
4. Open a spec slip → **Cover details**. Pick a policy type and cover type, add two covers with amounts, Save. In NetSuite the slip's *Cover Details* sublist shows them. Reopen in the portal, remove one, Save: in NetSuite that line is inactive.
5. Open a new endorsement on a policy whose slip has covers → **Cover details**. The slip's covers are listed. Change one amount, add one, Save. NetSuite shows the endorsement cover lines, and the slip's covers are updated. Reopening shows them read-only.
6. Open a fleet endorsement → **Fleet details**. Pick the fleet and a vehicle, enter a new sum insured, Save. NetSuite shows the line in *Endorsement Fleet Details*, with the difference.

## A7 — Permissions from the SIB Portal Role, checked on the server; buttons hidden; scope

**Changed**
- `lib/portal_perms.js` reads your **SIB Portal Role** (`customrecord_itbs_smp_role`) **on every request**. A change to the role applies on the next click.
- **View** per type uses the role's existing checkboxes (lead, opportunity, specification slip, quotation, risk assessment, placing order, vendor bills, insurance policies, customer invoice, payment, endorsement, claim). Create/edit default to the view right unless the optional `_create`/`_edit` fields exist.
- **Specials:**
  - approve PO = `custrecord_itbs_approve_purchase_order`
  - set slip won, approve CRA, issue policy, accept payment, manage roles: their optional fields, else a default
- **Scope:**
  - *View all transactions* ticked → **all**;
  - departments set on the role → **team** (records of employees in those departments, plus your own);
  - else → **own** (you are the sales rep or owner).
- Every op checks the right on the server. A blocked request returns "Your portal role does not include …" even if someone calls the URL directly.
- The page hides menu items, *New* buttons, steps and *Edit* the user can't use. **Roles & permissions** now shows the real roles from NetSuite.

**Test**
1. Sign in as a **CSO**. The sidebar shows only the types ticked on the CSO role, and the lists only show records where the CSO is sales rep/owner.
2. Sign in as a **Team Leader** whose role lists departments. Lists include the records of that team's employees.
3. Untick *Placing Order* on the CSO role in NetSuite and click any link in the portal. Placing Orders disappears after the next page load. Opening `#/placing` shows "Not available for your role".
4. Server check: as the Operating Manager, copy the address of a record that belongs to another rep (e.g. `#/quotations/EST/SIB/…`). Paste it into the CSO's session. The page says "… was not found, or is outside the records your role can see". The server refused it, not just the page.
5. **Roles & permissions** lists each active role with its rights and scope.

## A8 — Audit screen from NetSuite, and per-record history with system notes

**Changed**
- **Audit trail** reads `customrecord_itbs_portal_audit_log` (op `auditLog`). It has search, From/To, Module and Result filters and paging. Users without *View all transactions* see only their own actions.
- Every record page has a **History** tab: the portal's audit entries for that record **plus NetSuite system notes** (who changed which field, old → new).

**Test**
1. Do any step (A1), then open **Audit trail**. Your entry is on top with module, action, result and details. Filter by Module and by *Failure*.
2. Sign in as a CSO. Only the CSO's own entries show.
3. Open the record you changed, **History** tab. The portal entry and the NetSuite system notes (e.g. Status changed) are listed, newest first. Compare with *System Information › System Notes* in NetSuite.

## A9 — Print (NetSuite PDF + preview), email with PDF saved on record, notes/calls/tasks

**Changed**
- **Print**: transactions use NetSuite's PDF template (`render.transaction`); prospects use the CIF Suitelets. The PDF opens in a preview dialog with **Download**.
- **Email**: To/Cc/Subject/Message, with an option to attach the PDF. Sent through NetSuite from your employee email and **attached to the record** (Communication tab), so it shows in NetSuite.
- **Add note / Log call / New task**: saved on the record in NetSuite. The **Activity** tab lists notes, calls, tasks and emails.

**Test**
1. Open a quotation and click **Print**. The preview shows the same PDF as *Print* in NetSuite. Download works.
2. **Email** it to yourself with *Attach PDF* ticked. You receive it with the PDF. In NetSuite, the quotation's *Communication › Messages* shows the email.
3. **Add note** → the note appears in the Activity tab and on the record's *User Notes* in NetSuite. **Log call** → a phone call linked to the record/client. **New task** with a due date → a task assigned to you.

## A10 — Hash routes and breadcrumb

**Changed**
- Addresses are now `#/policies` (list) and `#/policies/POL/SIB/512` (record; the number keeps its slashes), plus `#/approvals`, `#/audit` and so on.
- Each screen is a browser history entry, so **Back/Forward work** and links can be bookmarked or shared. Old links (`#record/policies/POL%2FSIB%2F512`) still open and are rewritten to the new form.
- Breadcrumb: **Dashboard › Policies › POL/SIB/512**. Every part except the last is clickable.

**Test** (also works in the standalone demo)
1. Open a policy. The address ends in `#/policies/POL/SIB/…` and the breadcrumb reads *Dashboard › Policies › POL/SIB/…*.
2. Press the browser **Back** button → the Policies list. **Forward** → the policy again.
3. Copy the address, open it in a new tab (signed in) → the same record opens directly.
4. Edit the address to another number of the same type → that record opens.

---

## What I tested here
- `node --check` on every Suitelet and lib file, and on the page script.
- All 13 list queries, filter options, scope (own/team/all), duplicate check, audit-log query, activity queries: run against the **sandbox** via SuiteQL.
- **Demo mode** in the browser: lists, filters, record pages, routes, Back/Forward, breadcrumb, old-link rewrite.
- **Live-mode front end** in the browser against a mocked data Suitelet:
  - record page with lines, links, Activity and History tabs;
  - Approve, and Reject with reason;
  - Print preview, Email dialog, New task;
  - Approvals, Audit trail, Roles screens;
  - search and the 30-day default sent to NetSuite;
  - buttons hidden by role.
- **Not yet run inside NetSuite** (needs the upload): the Suitelet ops themselves, `record`/`workflow`/`render`/`email` calls. That is what the steps above are for.

## Flags (need a decision or setup from SIB)
- **F1** — Approve/Reject needs the 3 workflow deployment parameters (0.3). The workflow runs as the Suitelet's role. The audit log records the real portal user.
- **F2** — *Issue Policy* (from a bill) and *Create Customer Invoice* (from a policy) open NetSuite. SIB needs to confirm how those records are raised before the portal does it itself.
- **F3** — MRA fiscalisation is not ported. The portal only shows the MRA status that NetSuite holds.
- **F4** — Hold/unhold and set-new-amount scripts are Speedfreight-only, so they are not used.
- **F5** — Two CSO role records exist (ids 1 and 2). Worth merging so users get one consistent set of rights.
- **F6** — The optional role checkboxes (0.3 step 3) are only needed if you want create/edit rights separate from view.
- **F7** — Sandbox data is older than 30 days, so clear the Date filter while testing.
