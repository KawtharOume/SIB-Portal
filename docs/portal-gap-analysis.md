# SIB Portal: what to build on each screen

_Version 3.6, updated 22 Dec 2026 (3.6: cover details can be added on the New and Edit spec slip forms, as in NetSuite's Add Cover Details pop-up; 3.5: New policy form built like NetSuite's two policy forms, with a Motor / Non-Motor switch, autofill from the customer, quotation, placing order or vehicle, working item lines, and a real save to NetSuite; the old blank-line Items card removed from every form; 3.4: spec slips save Non-Motor slips on the Non-Motor form, Edit opens the full form with attachments, the slip page hides empty boxes; 3.3: the New spec slip form is laid out like NetSuite, fills from the opportunity, and has working date boxes; 3.2: Ask AI renamed AskIQ; InsurIQ logo merged from the sandbox; 3.1: header buttons on every screen sit side by side). Version 2 was written on 10 Dec. This version records what has been built since then (commits `f7b08e9` → `2c77998`, by Haya and Nusayhah) and what is still left. Based on SIB's own NetSuite setup in SIB SB (8332859-sb1, subsidiary 11, **Safelane Insurance Brokers Ltd**). The Omnicane portal is used only as the benchmark for how complete a screen should feel._

## The idea in one paragraph

Everything SIB does already exists in NetSuite: the records, the fields, the statuses, the approval rules, the buttons ITBS added. The portal's job is to **show those same records and do those same actions in a simpler screen**. It should not invent its own rules. Where NetSuite already decides something (who approves, what number a record gets, what a button does), the portal asks NetSuite to do it and then shows the result. Omnicane is only the yardstick for *how complete* each screen should be, not for *how SIB works*.

## How to read this document

Each section has a status:
- **Done**: built and in git.
- **Partly done**: works, but something listed under *Still to do* is missing.
- **Not started**: nothing built yet.

Then:
- **What it's for**: the job the screen does for SIB staff.
- **What changed since v2**: what was built, in plain words.
- **Still to do**: numbered tasks. Each says what the user does, what happens in NetSuite, and anything to watch out for.
- **Nice to have**: extras for later.

"Built" means the code is in git. How to test each part in the sandbox is in [portal-changes-A1-A10.md](portal-changes-A1-A10.md).

---

## What changed since v2, in short

1. **The buttons work.** A new server step (`action`) does each next step in NetSuite, checks the user's role, writes the audit log, and opens the record it created.
2. **All 13 lists read from NetSuite**, always limited to SIB (subsidiary 11), 25 rows per page.
3. **Search and filters run in NetSuite**, not just on the rows on screen. Lists open on the last 30 days. Lists also have one-click views, your own saved views, and **Export to Excel**.
4. **Record pages show the full NetSuite record** (fields, lines, linked records). Every made-up value was removed.
5. **The browser-side NetSuite checks are copied to the server**: duplicate leads, Won needs an insurer, CRA lines must be scored, endorsement differences.
6. **The ITBS buttons are ported**: Create Placing Order (line for line), Print CIF, Cover details, Fleet details.
7. **Permissions come from the SIB Portal Role** and are checked on the server, with an own / team / all scope.
8. **History**: an Audit Trail screen from NetSuite, and a History tab on every record that combines portal actions and NetSuite system notes in plain words.
9. **Print, Email, notes, calls, tasks.** Print and Email sit in the record header (only when there is a printout). Notes, calls, tasks and emails are on the **Communication** tab, as in Omnicane.
10. **Web addresses per screen** (`#/policies/POL/SIB/512`), so Back / Forward and shared links work, plus a breadcrumb.
11. **Screens rebuilt in depth:** Leads (enhancement register ENH-001…036, WhatsApp, attachments), Opportunities (ENH-038…061, edit, lost reason, print), Vehicles Insured (new), Specification Slips (create, edit, insurer list, waiting days, Set Lost, every NetSuite section), Quotations (edit), Prospects (create on the SIB Prospect Form), Customers (new: create, edit, print client form).
12. **Look:** sidebar that slides in like the Procurement portal, top bar with Back and breadcrumb. The "design F" restyle was tried and rolled back. **New in 3.1:** on every list, **Export to Excel** now sits next to the **+ New …** button in the page header (it used to sit on a separate row below it), and all header buttons on every screen share one row, one height and one rounded style. **New in 3.2:** the assistant is renamed **AskIQ** (button, panel title, messages and the AI's own name). The InsurIQ logo and intro that were uploaded to the sandbox are now in git too. **InsurIQ logo colours (15 Dec):** the logo on the loading screen, sign-in screen and sidebar, and the loading icons, now use the Itelligence red and grey (#EC1F27 / #8E8E92) instead of Safelane blue and teal. The animations are unchanged. **Matched to KinetIQ (15 Dec):** "Insur" in grey (white on dark), "IQ" in solid red, tagline INSURANCE BROKING, SIMPLIFIED in small spaced grey capitals, right-aligned, with SIMPLIFIED in red; Montserrat for the geometric KinetIQ look; flat red shield. **Tab and splash (15 Dec):** the browser tab is now titled InsurIQ with the red shield as its icon (it replaces the Safelane icon NetSuite showed by default), and the loading screen is dark (#262628) with the white-and-red lockup. **Shield F, soft 3D (15 Dec):** the shield everywhere (loading screen, sign-in, sidebar, loaders, tab icon) is now a rounded shield in red lit from the top left, with a soft grey shadow beneath and a grey edge; chosen from six softer options after a riveted version felt too much like a battle shield. The white network and every animation are unchanged. Animations unchanged. Colours are unchanged: a new InsurIQ colour scheme was tried on 15 Dec and rolled back, because the portal's look is being redesigned separately.

One thing to know: when a list comes back empty from NetSuite (even without the 30-day limit), it **shows sample records with a note** so it can still be tested (`277fdc2`). Remember to remove this before SIB uses the portal for real, or users may mistake sample rows for real ones.

---

## Part A. Things every screen needs

| # | What | Status | What changed / what's left |
|---|---|---|---|
| A1 | Buttons that do the step in NetSuite | **Done** | Server step `action` in `lib/portal_actions.js`: role check → find the record by its number within your scope → NetSuite step → audit entry → open the new record. Two steps still open NetSuite instead (Issue Policy, Create Customer Invoice), see C13 / C14. |
| A2 | Real data on every list | **Done** | All 13 lists in `lib/portal_data.js`, subsidiary 11 only. **Left:** remove the sample fallback before go-live. |
| A3 | Search and filters in NetSuite | **Done** | Search, date, status, rep, insurer, class, department filters sent as SuiteQL parameters; options from NetSuite; saved views; Export to Excel. |
| A4 | Full record, not the list row | **Done** | `getRecord` in `lib/portal_records.js`: real fields, lines, linked records. Invented values removed. |
| A5 | Copy NetSuite's browser-side checks | **Done** | `lib/portal_validation.js`. **Left:** add the check for each new form as it's built (CRA questions, endorsement create). |
| A6 | Same logic as the ITBS buttons | **Mostly done** | Create Placing Order, Create Quotation / Specification, Set Won, Print CIF, Cover details, Fleet details ported. **Not ported:** MRA e-invoicing (the portal only shows NetSuite's MRA status). Hold / unhold turned out to be Speedfreight-only, so not needed. |
| A7 | Permissions on the server | **Done** | `lib/portal_perms.js` reads the role on every request; buttons and menu items hidden; own / team / all scope; NetSuite Administrator gets full rights. **Left:** merge the two CSO role records (ids 1 and 2). Add the optional create / edit tick-boxes if SIB wants them separate from view. |
| A8 | History on every record | **Done** | Audit Trail screen from the audit log record; History tab per record, shown as a plain timeline. |
| A9 | Print, email, notes | **Done** | NetSuite PDF in a preview, email saved on the record, notes / calls / tasks on the Communication tab. |
| A10 | Links that survive a refresh | **Done** | Hash routes, Back / Forward, breadcrumb, old links rewritten. |
| A11 | **AskIQ** assistant on every screen (was Ask AI; renamed 15 Dec, v3.2) | **Built, not yet tested in NetSuite** | New, 15 Dec. Same design as the Omnicane portal's AI agent. An *Ask AI* button (bottom right) opens a chat panel. Server step `askAi` (`lib/portal_ai.js`) finds the records the question is about (the record on screen, record numbers, client names, unpaid / overdue invoices, policies due for renewal, placing orders waiting for approval, lists by date), always within the user's portal role. It sends them to NetSuite's own AI (`N/llm`), which answers in a few lines, and each record it mentions is a link that opens it. If NetSuite AI is off or its free monthly usage is used up, it still answers by listing the matching records. It also answers **general questions** like the Omnicane one: how to do something in the portal (from a built-in portal guide), what an insurance term means, help drafting a client email, everyday questions. These skip the record lookups. Record facts stay strict: it never makes up record numbers, names or amounts. Each question is written to the audit log. **Left:** upload `lib/portal_ai.js`, the data Suitelet and `portal.html`, and check that Generative AI is turned on in SIB SB (Setup > Company > Enable Features > SuiteCloud > *Generative AI*). |

---

## Part B. Approvals (SIB's own setup, not Omnicane's)

**Status: Partly done.**

**How SIB approves in NetSuite:** placing slips through **SuiteApprovals** (rule *SIB Placing Slip Approval*, group **SIB Placing Slip Motor**), internal POs through rule *SIB Internal Purchase Order Approval* (group **SIB Purchase Order Internal**), journals through *SIB Journal Approval* (Bryan Yip Sing Cheung), and Risk Assessments through their own approval fields.

**What changed since v2:**
- **Approve / Reject on a placing order** presses NetSuite's own workflow buttons, so SuiteApprovals keeps its history and emails. The reject reason is saved as a note. This needs **3 settings on the data Suitelet deployment** (workflow id, approve button id, reject button id). Without them the user gets a clear "not set" message.
- **Approve / Reject on a Risk Assessment** from the CRA record. Approve is refused while any risk line is unscored.
- The **Approvals screen** reads the real pending placing orders.

**Still to do:**
1. **Fill in the 3 workflow settings** on the deployment (flag F1). Until then, Approve / Reject on placing orders doesn't work in live.
2. **Show only what's waiting for me.** The queue lists *every* pending placing order to anyone who can view placing orders. Filter it to the members of the SuiteApprovals group on the rule (and their delegates), so a CSO doesn't see approvals that aren't theirs.
3. **Add Risk Assessments to the Approvals screen** (10 pending, all High risk), as a second tab, for users whose *Next Approver* field names them.
4. **Separate placing slips from internal POs** using the same saved searches SuiteApprovals uses (4946 / 4947).
5. **Show SuiteApprovals' own approval history** (its *Approval History* records) on the placing order, not just the portal's.
6. **Nice to have:** a link to SuiteApprovals' delegation page, and Journals in the portal for the Accounts role, if SIB wants it.

---

## Part C. Screen by screen

### C1. Sign-in. Status: Partly done
**What it's for:** let SIB staff in safely, without a NetSuite login.
**What changed since v2:** nothing.
**Still to do:**
1. **Forgot password is fake.** The button only shows "A reset link would be sent to …". Build a real one: email a one-time link (valid about 30 minutes) that lets the user set a new password on their SIB Portal Access record.
2. **Lock the account after about 5 wrong passwords** for 15 minutes, or until an admin unlocks it. `lib/portal_auth.js` has no lockout today.
3. **Sign out after inactivity** (for example 1 hour, as Omnicane does), with a warning first. Today the sign-in lasts 2 days.
4. **Hide the "Sign in as" role picker** in the live portal. It's for the demo only.

### C2. Dashboard. Status: Not started (live)
**What it's for:** the first screen each morning, showing what needs doing and how the business is going.
**What changed since v2:** only the "awaiting approval" count is live. Everything else is still worked out from the sample rows, and "+18% on August" and "Oldest is 2 days old" are still typed into the code.
**Still to do:**
1. **One server step (for example `dashboard`) returning SIB's real figures** (subsidiary 11, limited to the user's scope): premium placed this month and this year; open invoice balance by age (0–30 / 31–60 / 61–90 / 90+ days); open claims; **policies ending in 30 / 60 / 90 days** (129 / 134 / 169 today); placing orders waiting and the oldest; slips still Submitted.
2. **Every number opens its list already filtered**, using the filters that already exist (A3).
3. **"Needs your attention" from real rules:** placing orders waiting more than 2 days, slips Submitted 7+ days (the slip list already counts *waiting days*), overdue invoices on my clients, CRAs waiting for me, policies ending this month with no renewal started.
4. **Target from NetSuite** (sales quota or a small custom record) instead of the fixed number.

**Nice to have:** this year vs last year, Team Leader view by rep.

### C3. Notifications. Status: Partly done
**What it's for:** tell each user what changed that concerns them.
**What changed since v2:** in live mode the sample messages are gone. The screen lists placing orders awaiting approval, but only for users who can approve. Everyone else sees an empty page.
**Still to do:**
1. **Add notifications for everyone:** my clients' policies ending soon, my placing orders or CRAs approved / rejected, overdue invoices on my clients, claims on my clients updated, tasks assigned to me.
2. **Read / unread stored in NetSuite** (a small custom record), a count on the sidebar, *Mark all read*, and a click opens the record.

**Nice to have:** a daily email summary, and renewal reminders by scheduled script.

### C4. Approvals. Status: Partly done
See **Part B**.

### C5. Leads. Status: Done (small items left)
**What it's for:** capture a new enquiry (person or company) and follow it until it becomes an opportunity.
**What changed since v2:**
- **Lead view subtabs (17 Dec):** Risk assessments is its own subtab (Opportunities, Quotations, Risk assessments, Compliance, Communication, History), each row opening its assessment. The Compliance subtab shows only the compliance items; each item's Document shows its file name and opens from there, and those documents are no longer listed under Attachments (they stay attached to the lead in NetSuite). The same subtabs apply to prospects.
- **Business Activity is free text (17 Dec),** as on the SIB Lead Form, saved to its Business Activity field (no dropdown).
- **More lead fixes (17 Dec):** Transaction Type starts as Business to Consumer (can be changed); Lead Source is no longer on the lead form; an individual lead's view no longer shows Company Name (and a company's no longer shows First/Last Name), and "lastname" reads "Last Name"; in every Attachments card the file name opens the file, replacing the View and maximise buttons (the opened preview keeps its maximise button).
- **Edit works like NetSuite (17 Dec):** Edit on a lead opens the whole lead form filled from NetSuite (details, contact person, address, compliance items, attachments) instead of only the status. Saving updates the lead, its contact person and its compliance items. Company / Individual can't be switched, as in NetSuite.
- **Phone numbers are checked against the lead's country (17 Dec):** a company's numbers against its address country; an individual's against Mauritius when their Nationality is Residence, otherwise their address country. Either the number alone or with the country code is accepted (Mauritius: 57574356 or +23057574356) and it is saved as +23057574356. Country is now a searchable list of every country. The page and NetSuite use the same rules (lib/portal_phone.js).
- **NIC / passport number and Transaction Type are required (17 Dec),** as on the SIB Lead Form in NetSuite (this replaces ENH-005's "NIC optional").
- **Shows on the SIB Lead Form (17 Dec):** the VAT number is saved in VAT Certificate (the field SIB's records and the form use), and the Business Activity text is saved straight to the field the form shows. Still hidden on that form: Office Number (Alt. Phone), Politically Exposed Person and the contact person list. They are saved, but the form itself would need those fields switched on.
- **No upload on the lead view (17 Dec):** attachments are added on New / Edit, as for customers and prospects; the view lists them.
- **Convert to Opportunity opens the New opportunity form (16 Dec),** filled in from the lead: the lead as Lead/Prospect, its sales rep and currency, Department from the rep's own department (Location follows Department), Status 02-In Discussion and Expected Close today. Saving creates the opportunity in NetSuite, and the lead becomes a prospect. (It used to be a small popup that created the opportunity straight away.)
- **Duplicate check** (name, NIC / passport, BRN, email, mobile) with *Create anyway*. **Fixed (16 Dec):** if NetSuite then refused the save, the popup stayed open on "Saving…" and kept coming back after the details were changed. It now closes and NetSuite's message shows. The popup also says which details match. This applies to leads, prospects and customers.
- **The form follows the enhancement register (ENH-001…036):** Title label, Gender "Others", Business Activity as NetSuite's own dropdown, Phone required, Home Phone removed, subsidiary hidden (always SIB), and for companies a required Contact Person (saved as a NetSuite contact) and Office Number.
- **WhatsApp Number** (ENH-027).
- **Saved on the SIB Lead Form (16 Dec).** New leads used to land on NetSuite's standard lead form, so WhatsApp Number and the SIB tabs did not show in NetSuite. They are now created on the SIB Lead Form (id 1188).
- **Tested end to end in the sandbox (16 Dec)** with LEAD/SIB/3576: SIB Lead Form, every field, address, contact, compliance item with its document, and both files (File Cabinet Leads folder and the lead's Files tab). Convert to Opportunity opened the New opportunity form with the lead, rep, department, 02-In Discussion, today and MUR filled in.
- **Business Activity shows on the SIB Lead Form (16 Dec):** the form shows the older free-text Business Activity field, while the portal's dropdown saves to the list field (custentity46). The chosen activity's name is now written to both.
- **Searchable dropdowns (16 Dec):** every dropdown on the New lead form can be typed into to narrow the list, like the customer form.
- **Address 1 and Address 2** as on NetSuite (16 Dec). The single Address line was rolled back.
- **Compliance on the New lead form (16 Dec):** the Senior Executives of State-Owned Corporations flag and Compliance Items (item, document, reference, dates, location, status). They are saved once NetSuite has created the lead, and each document is uploaded first.
- **The three Tax & compliance boxes** (Politically Exposed Person, CRA Completed, Blacklisted) are unticked unless the user ticks them.
- **Attachments on the New lead form**, uploaded right after the lead is created. They are stored in the File Cabinet under SuiteScripts > ITBS SIB Portal Insurance > Portal Attachments > Leads, and attached to the lead (Communication > Files). **Fixed (16 Dec):** file types the portal did not know (webp, zip...) were saved as plain text and came out unreadable. They are now kept as binary. If NetSuite will not attach a file to the lead itself, it is attached to the customer record underneath.
- **Saving no longer fails** on NetSuite-only mandatory fields.
- Edit status, related opportunities and activities, Communication and History tabs.

**Still to do:**
1. **Edit the whole lead**, not just its status (the allowed-field list already exists in `portal_leads.js`).
2. **Mark as lost** with a reason, and **reassign** to another rep (Team Leader only).
3. **Drop or fill "Line" and "Readiness"** on the list if they're still empty in NetSuite.

**Nice to have:** board view by status, import from a spreadsheet, automatic follow-up task.

### C6. Opportunities. Status: Done (small items left)
**What it's for:** a client wants cover. Record what they want and track the chance of winning it.
**What changed since v2:** full record from NetSuite; **create and edit** saved to NetSuite; register items ENH-038…061 (Motor and Non-Motor fields); a lost Motor opportunity needs a lost reason; **Print**; **Create Specification** copies the header, lines and first vehicle onto a new slip; Motor / Non-Motor picked in the Type field; vehicle link.
**Still to do:**
1. **Check the new-opportunity Save button.** In `saveForm`, an opportunity form clears the generic Save button. Make sure the opportunity form's own Save works for every role.
2. **Nice to have:** pipeline board by status, weighted pipeline per rep.

### C7. Vehicles Insured (new screen). Status: Done
**What it's for:** the vehicles linked to motor opportunities and slips.
**What changed since v2:** new screen and record page, create a vehicle from an opportunity, print.
**Still to do:** nothing planned. Check with SIB whether they also want a fleet view (Fleet / Vehicle Fleet records).

### C8. Specification Slips. Status: Done (one big extra left)
**What it's for:** describe the risk and covers so insurers can quote, then mark which insurer won.
**What changed since v2:**
- **New slips save to NetSuite.** Picking the opportunity fills Type, Customer, Class, rep, department, location and vehicle. The period defaults to one year. Posting period, subsidiary and location are filled in for the user.
- **Insurer** is a type-or-pick list of the insurers SIB uses.
- **Edit** a saved slip: insurer, premium, sum insured, period, memo.
- **Set Won** (needs an insurer), **Set Lost** with a reason, **Create Quotation** (refuses a duplicate).
- **Cover details** pop-up (port of the ITBS one) and a **Premium lines** tab.
- The page shows **every NetSuite section** in NetSuite's order. Unused NetSuite tabs and dead buttons were removed, and rare fields fold away.
- The list shows **Waiting** days for Submitted slips (amber from 7, red from 14).

**What changed in 3.3 (16 Dec):**
- **The New spec slip form looks like NetSuite's.** Same sections in the same order: Primary Information, Placing Details, Sales Information, Classification, Driver Details, then Items. Nothing is folded away any more.
- **Status is Submitted by default** (NetSuite only has Submitted and Won).
- **Picking the opportunity fills the slip from NetSuite**: customer, type, fleet, class, sales rep, partner, subsidiary, department, location, vehicle and sum insured, insurance type, plan, the **driver details** (from the opportunity, else the customer's name, occupation and date of birth) and the opportunity's **items**. Filled fields are shaded and every one can be changed.
- **Dropdowns use NetSuite's own lists** for that field (class, status, posting period, insurance type, plan, claim history, financial institutions, sales rep, partner, subsidiary, department, location), and you can type to find an option.
- **Dates fixed.** Typing a 0 used to wipe the whole date. Now you type dd/mm/yyyy (the slashes go in by themselves) or pick from the calendar button.
- **Everything on the form is saved on the slip**, not only the main fields.
- The slip page's **History** is a plain timeline, and Items is now called **Premium lines** on a saved slip.

**What changed in 3.6 (22 Dec):**
- **Cover details on the New and Edit slip forms.** A *Cover details* card under the items opens the same pop-up as NetSuite's *Add Cover Details*: pick a **Policy type** (only those of the slip's financial class: Motor 21, Non-Motor 23) and a **Cover type**, then enter the sum insured and premium of each cover. The card lists the covers with totals; each can be removed or changed.
- **Saved with the slip.** On New, the covers become the slip's *Specification Covers* lines right after the slip is saved (if that part fails, the slip is still saved and the message says to add them with Edit). On Edit, the slip's current covers are loaded; changed covers are updated, new ones added and removed ones made inactive, as ITBS's own script does. Covers are only sent when they changed.
- The slip page's *Cover details* tab shows them (demo too).
- Checked in NetSuite: Non-Motor slips (form 291) already carry cover lines (16 in the sandbox), Householders slips 89; Motor slips have none.

**What changed in 3.4 (17 Dec):**
- **Non-Motor slips were being saved on the Motor form** (e.g. SPS/SIB/6068), so NetSuite dropped their Non-Motor fields. A slip is now created on NetSuite's own form for its type: *SIB Specification Slip - Motor* or *- Non-Motor*.
- **The Non-Motor fields are saved**: PO #, Zone, Situation to be insured, Perils Insured, Use of premises, Construction Type & Surroundings, Year of Construction, Others, Security Measures. Before, they were on the form but never sent.
- **Zone is NetSuite's own list** (North, South… South-West). Perils, Construction Type and Security Measures are NetSuite's Cover Detail options, shown as chips you tick.
- **Required on a Non-Motor slip:** Zone and Situation to be insured, plus the fields NetSuite's Non-Motor form already marks * (Financial Institutions, Perils, Construction Type, Security Measures; all 154 Non-Motor slips in the sandbox have them).
- **Document # is no longer shown on the New form**: NetSuite gives the number on save.
- **Use of premises, Others and Year of Construction stay**: they are on NetSuite's Non-Motor form (37 of its 154 slips use Use of premises), so they were not a portal addition.
- **Items match NetSuite's columns**: Item, Description, Quantity, Rate, Amount, **Related Item**. The tax columns are gone (spec slips carry no tax lines in NetSuite). The related item comes from the item (e.g. Premium Control - AR → Premium Control - AP), as NetSuite does. On the slip page, Quantity shows as a number, not as money.
- **Attachments work on slips**: files are saved in the Portal Attachments folder (Specification Slips) and attached to the slip in NetSuite. The slip page lists them.
- **Edit opens the full form** with every field, the items and the attachments, all editable. Files can be viewed and added there. Items are rewritten in NetSuite only when they were changed.
- **The slip page shows only what the slip holds**: no more empty boxes with a dash and no unticked Fleet, and a Non-Motor slip shows its own sections (Perils, Construction, Security) instead of Placing/Driver details.

**Still to do:**
1. **Set Lost needs a "Lost" status** (status C) on the slip type in NetSuite. Checked on 16 Dec: the sandbox still has only Submitted (A) and Won (B). Not added yet, on purpose.
2. **Check on a real Non-Motor slip** in the live portal: create one, then open it in NetSuite and check it is on the Non-Motor form with Zone, Situation, Perils, Construction and Security filled in. Then edit it and add an attachment.
3. **SPS/SIB/6068** was saved on the Motor form before this fix. Change its form in NetSuite, or make it again from OPP/SIB/4778.
4. **Nice to have (big win):** send the slip to several insurers, type in or upload each answer, and compare side by side (Omnicane's RFQ idea, for insurers).

### C9. Quotations. Status: Done
**What it's for:** the price for the client, which becomes the placing order.
**What changed since v2:** full record with real lines; **Edit** saved to NetSuite (with tax codes); **Create Placing Order** is a line-for-line port of the ITBS button (form map, item 4851 skipped, placing-order ref written back); **Print** and **Email** with the PDF.
**Still to do (nice to have):** quote-expiry reminder, revised quotation as a new version.

### C10. Risk Assessment (CRA). Status: Partly done
**What it's for:** the compliance check on each client (Low / Medium / High). High risk needs approval.
**What changed since v2:** live list and record with the risk lines; **Approve / Reject** from the record (Approve refused while lines are unscored; Reject makes NetSuite blacklist and deactivate the client).
**Still to do:**
1. **New assessment form.** Today *New* on this list **pretends to save** ("saved — write-back arrives with the data Suitelet") and nothing is created. Build it: pick the client and risk profile, load that profile's questions (copy NetSuite's *Get Risk Profile Lines*), score each, save. NetSuite's *ITBS | UE | Risk Assessment* works out the level and sends High risk for approval.
2. **Periodic reviews due:** a filter or tab for clients whose review date has passed, with *Start review*.
3. **Put pending CRAs on the Approvals screen** (Part B, task 3).
4. **Warn on the placing order** when the client's CRA is missing, pending or High.

### C11. Prospects / CIF. Status: Done (small items left)
**What it's for:** a lead that has an opportunity becomes a prospect. The CIF holds their full details.
**What changed since v2:** **New prospect** saved on the SIB Prospect Form (default status *Prospect-02-In Discussion*), with the same duplicate, permission and audit checks as leads; attachments on the form; **Print CIF** runs the ITBS CIF Suitelets (individual and corporate); full record page.
**Still to do:**
1. **Edit a prospect** (if the customer edit doesn't already cover prospects, reuse it).
2. **KYC documents checklist** per client type, with upload and a "received" tick.
3. **DSU:** the record has 0 records in SIB. Ask SIB whether it's still used before building anything.

### C12. Customers (new screen). Status: Partly done
**What it's for:** everything about one client on one page.
**What changed since v2:** new list and record; **create** and **edit** customers; **Print client form** (Client Form for individuals, Corporate Form for companies).
**Still to do:**
1. **Tabs on the customer page** for policies (with end dates), quotations, endorsements, claims, invoices with balance, and payments, so this becomes the real "Client 360".
2. **Statement of account:** print or email what the client owes.

### C13. Placing Orders. Status: Partly done
**What it's for:** place the risk with the chosen insurer, approved before the insurer is billed.
**What changed since v2:** live list and record; created from a quotation with the ITBS logic; **Approve / Reject** through the SIB workflow; **Create Vendor Bill** (PO turned into a bill) once approved.
**Still to do:**
1. **Workflow settings** (Part B, task 1).
2. ***New* placing order pretends to save.** Placing orders should only be created from a quotation, so **hide the *New* button** on this list.
3. **Commission:** show the brokerage and the net amount due to the insurer. Ask SIB whether the *Brokerage Commission* field or the *Commission Rates* record is right.
4. **Email the placing slip to the insurer** after approval (Email already exists, so make it the suggested step).

### C14. Vendor Bills (insurer bills). Status: Partly done
**What it's for:** what SIB owes each insurer.
**What changed since v2:** live list and record; created from an approved placing order.
**Still to do:**
1. ***Issue Policy* only opens NetSuite** (flag F2). Ask SIB how a policy is raised from a bill today, then build that step in the portal.
2. ***New* vendor bill pretends to save.** Hide it (bills come from placing orders), or build it.
3. **Pay an insurer:** one bill payment covering several bills.

**Nice to have:** upload the insurer's debit note and let OCR + AI fill the bill (Omnicane's Quick Capture).

### C15. Policies. Status: Partly done (New policy built)
**What it's for:** the policy issued by the insurer.
**What changed since v2:** live list and full record, with linked opportunity, quotation, placing order and vehicle.
**New in 3.5 (17 Dec): New policy form.**
- **Motor / Non-Motor switch** at the top. It picks NetSuite's form: *SIB Insurance Policy - Motor* (form 288) or *SIB Insurance Policy Form Non Motor* (form 287). Each shows that form's own sections and fields in NetSuite's order: Motor has Primary Information, Customer, Vehicle, Insurer, Policy Details, Sales Information, Classification; Non-Motor has Primary Information, Sales Information, Classification. Custom Form and Document # are not shown as fields: the switch sets the form, and the number comes on save (both appear in the side summary).
- **Required fields are the same as NetSuite's.** Motor: Business Type, Customer, Date, Vehicle, Insurer, Plan, Policy Class, Renewable Flag, Subsidiary, Location. Non-Motor: Business Type, Customer, Date, Posting Period, Subsidiary, Location. Both need at least one item. Save lists whatever is missing and outlines it in red.
- **Autofill.** The customer (searchable by name, number, NIC/BRN, phone or e-mail), a quotation, a placing order or a vehicle registration each belong to one client. Pick any one and the rest fills in by following NetSuite's own links (quotation → placing order → vehicle): customer, opportunity, quotation, placing order, vehicle, RTO, policy type, insured value, insurer (from the placing order, else the slip), plan, policy class, class, department, location, sales rep, and the quotation's items. Filled-in fields are shaded and can be changed; a field the user picked is never overwritten. Picking another customer clears what came from the last one. Policy Start/Expiry follow the Date (one year less a day) and Posting Period follows the Date's month. If a policy already exists on that quotation, the form warns about a duplicate.
- **Items work.** Add item, Add multiple, Clear all lines, copy a line (+) and remove a line (×). Quantity × Rate recalculates Amount. Discount Item fills its Rate (a % or an amount) and the summary shows Subtotal, Discount Item and Total, as NetSuite does. NetSuite's Options column and the Promotions / Billing / Accounting / Communication / System Information subtabs are left off the new form: they do nothing on a new policy. *Policy Cancelled* is also left off a new policy (see 3 below).
- **Save** writes the policy to NetSuite through new server steps `policyFormOptions`, `policyLinks` and `policyCreate` (`lib/portal_policy.js`, wired in the data Suitelet). Lists come from the policy forms themselves; customers, quotations, placing orders and vehicles are limited to Safelane. Attachments dropped on the form are uploaded after the save. In the standalone demo it saves to the sample list only.
- **Fixes after the first test in SB (17 Dec):** NetSuite's old "One blank line shown. Line entry arrives with the data Suitelet." Items card is gone from every form: Policy, Placing Order and the other forms with items now use the working line editor, and Claims (a Notes list) point to the Communication tab instead. A vehicle with no registration number now shows its record name (e.g. 9022AG26) instead of its internal id, and a customer's vehicles include those on their opportunities. Picking a quotation now adds its items after any lines the user already entered, instead of skipping them. Checked live in SB: picking EST/SIB/3688 fills customer, insurer, plan, placing order, vehicle 9022AG26 and 5 items (61,578.30), and warns that POLICY/SIB/3559 already exists on it.
- **Items laid out like NetSuite again (17 Dec):** the New policy Items section has NetSuite's subtabs (Items, Promotions, Billing, Accounting, Communication, System Information), its buttons (Clear All Lines, Add, Copy Previous, Insert, Remove) and its columns including Options, and they all work. Click a line's item to select it; Copy Previous copies it below, Insert adds a new item above it, Remove deletes it. The other subtabs say in one line what NetSuite puts there.
- **Left:** uploaded and the form checked live in SB; still to test a real Motor and a Non-Motor save in SB. The portal role needs *Transactions → Insurance Policy* (create) and view on Vehicle Insured. Check whether NetSuite's Non-Motor form also carries Quotation Ref (the portal shows it, because SIB's Non-Motor policies have one set).
**Still to do:**
1. ***Create Customer Invoice* only opens NetSuite** (flag F2). Ask SIB, then build it.
2. ~~*New* policy pretends to save.~~ Done in 3.5 (above). *Issue Policy* from a vendor bill (C14) can now open this form already filled from the bill's placing order.
3. **Cancel policy:** tick *Cancel Policy*, set the date and reason, and create the credit note when money is due back.
4. **Print the policy schedule / cover note.**
5. **Tabs** for the policy's endorsements, claims, invoices and payments (if not already in the related records).

### C16. Renewals (new screen). Status: Not started
**What it's for:** don't lose clients when their policy ends. 432 policies end in the next 90 days.
**Still to do:**
1. **Renewals list:** renewable policies (`custbody_itbs_ins_renew_flag`) ending in the next 30 / 60 / 90 days, plus those past their end date and not renewed, with client, insurer, premium and rep.
2. **Status per policy:** *To contact → Quote sent → Renewed → Lost*, using the *Renewal* tick (`custbody_itbs_abc_renewal_check`) plus a renewal status field if SIB agrees.
3. **Renew button:** creates the renewal opportunity already filled from the old policy, then the normal flow continues (slip → quotation → placing order).
4. **Reminders** to the rep at 60 / 30 / 7 days (scheduled script), plus an optional client renewal notice.

### C17. Endorsements. Status: Partly done
**What it's for:** a change to a live policy (vehicle change, laid-up notice, sum insured change, cancellation…).
**What changed since v2:** live list and record with lines and the difference recomputed; **Cover details** pop-up (starts from the slip's covers and updates the slip like NetSuite does; can be set once); **Fleet details** pop-up (pick fleet and vehicle, new sum insured and its difference, registration, colour, engine, cc).
**Still to do:**
1. ***New* endorsement pretends to save.** Build it **from the policy page**: the form is filled from the policy, the user changes what's different, the server works out the difference, and NetSuite's own scripts update the policy.
2. **Bill the difference:** ask SIB how it's done today (the record has *SIB Vendor Credit* / *Vendor Endo Positive* fields). Then extra premium becomes an invoice, and a refund becomes a credit note, with the matching insurer bill or credit.

### C18. Claims. Status: Partly done (read-only)
**What it's for:** help a client claim from the insurer and follow it until paid.
**What changed since v2:** live list and full record (all the claim form fields, no invented documents or handler).
**Still to do:**
1. ***New* claim pretends to save.** Build it **from the policy**: client, policy, insurer and vehicle filled in, plus date / place / description of the loss, driver and third party.
2. **Move a claim through its stages** using the real dates on the record (surveyor, authorisation, repairs, settled) and the amount payable / excess.
3. **Documents checklist:** claim form, police report, licence, estimates, photos, each uploaded and ticked, with a "missing documents" reminder.

### C19. Customer Invoices. Status: Partly done
**What it's for:** bill the client for the premium.
**What changed since v2:** live list and record; **Accept Payment** turns the invoice into a NetSuite payment (amount, reference); Print and Email.
**Still to do:**
1. ***New* invoice pretends to save.** Hide it until *Create Customer Invoice* from a policy is built (C15).
2. **MRA e-invoice:** the portal only shows NetSuite's MRA status (flag F3). Decide with SIB whether to send to MRA from the portal (port of the ITBS E-Invoice button) or keep it in NetSuite.
3. **Show days overdue** on the list.

### C20. Payments. Status: Partly done
**What it's for:** money received from clients.
**What changed since v2:** live list and record, with the invoices it paid.
**Still to do:**
1. ***New* payment pretends to save.** Hide it, because payments are made with *Accept Payment* on the invoice.
2. **Print / email the receipt.**

### C21. Reports. Status: Not started (live)
**What it's for:** monthly figures for managers.
**What changed since v2:** nothing. Still sample data, still the made-up calculation (quotations × 0.4) and "+18% vs Aug". Lists now have Export to Excel, which covers some needs.
**Still to do:**
1. **Use the same server figures as the Dashboard** (C2) and remove the made-up calculation.
2. **Standard reports** with filters and a CSV / PDF download: production by insurer / class / rep, money owed by age, money owed to insurers, renewals, claims register, pipeline by rep.

### C22. Audit Trail. Status: Done
**What changed since v2:** reads the real audit log with search, dates, module and result filters, and paging. CSOs see only their own actions.

### C23. Roles & Permissions. Status: Partly done
**What changed since v2:** shows the real SIB Portal Role records with their rights and scope.
**Still to do:** let an admin change the tick-boxes and give people access (SIB Portal Access records) from the portal, logged in the audit trail. Merge the two CSO roles (flag F5).

---

## Part D. What to work on next

**Fix soon (quick and important):**
1. **Hide the *New* button** on CRA, Placing Orders, Vendor Bills, Policies, Endorsements, Claims, Invoices and Payments until each create is built. Today those forms say "saved" but nothing reaches NetSuite.
2. **Fill in the 3 approval workflow settings** and **filter the Approvals queue to the right approvers** (Part B).
3. **Plan how to turn off the sample-data fallback** on lists before go-live.

**Next big pieces:**
4. **Dashboard + Reports** (C2, C21): one server step feeds both.
5. **Renewals** (C16): the highest business value.
6. **Endorsement and Claim from a policy** (C17, C18) and **new Risk Assessment** (C10).
7. **Issue Policy and Create Invoice in the portal** (C14, C15), once SIB answers flag F2.
8. **Sign-in hardening** (C1): real reset link, lockout, inactivity sign-out.
9. **AskIQ** (A11): test in SIB SB once uploaded, and confirm NetSuite Generative AI is enabled there.

## Questions still open with SIB

1. **F2:** how is a policy raised from a vendor bill, and an invoice from a policy?
2. **F3:** should the portal send invoices to MRA, or leave that in NetSuite?
3. **Commission:** use the *Brokerage Commission* field on the placing order, or the *Commission Rates* record?
4. **Endorsements:** how are premium differences billed (client invoice / credit note, insurer bill / credit)?
5. Is the **DSU** record still used?
6. Should **Journals** approval be in the portal for Accounts?
7. Which field holds the **policy cancellation reason** (`custbody4` today)?
8. **F5:** merge the two CSO role records?
