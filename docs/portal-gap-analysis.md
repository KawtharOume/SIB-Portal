# SIB Portal: what to build on each screen

_Updated 10 Dec 2026. Based on SIB's own NetSuite setup in SIB SB (8332859-sb1, subsidiary **Safelane Insurance Brokers Ltd**), with the Omnicane portal used only as the benchmark for how complete a screen should feel._

## The idea in one paragraph

Everything SIB does already exists in NetSuite: the records, the fields, the statuses, the approval rules, the buttons ITBS added. The portal's job is to **show those same records and do those same actions in a simpler screen**. It should not invent its own rules. Where NetSuite already decides something (who approves, what number a record gets, what a button does), the portal should **ask NetSuite to do it** and then show the result. Omnicane is only the yardstick for *how complete* each screen should be (real data, real buttons, history, printing, emails), not for *how SIB works*.

## How to read each screen

- **What it's for**: the job the screen does for SIB staff.
- **Today**: what the portal does right now.
- **Tasks**: what to build, numbered. Each task says what the user does, what happens in NetSuite, and anything to watch out for.
- **Nice to have**: extras for later.

---

## Part A. Things every screen needs (do these first)

These sit underneath all the screens. Without them a screen can look right but not actually work.

### A1. Make the buttons actually do something
**The problem:** in live mode, buttons like *Convert to Opportunity*, *Approve* and *Reject* send a request called `action` to the server, and the server doesn't know it, so it replies "Unsupported operation". Nothing happens in NetSuite.
**The task:** add an `action` handler to `suitelet/itbs_sl_portal_data.js`. It receives "which record, which button", checks that the signed-in user is allowed to press it, does the step in NetSuite, writes the audit log, and tells the screen which record to open next. One small function per button, kept in its own `lib/` file per record (like `portal_leads.js` already is).

### A2. Show real data on every list
**The problem:** only Leads, Prospects, Opportunities and Quotations read from NetSuite. The other 9 lists show rows typed into `portal.html` on 9 Sep.
**The task:** add each remaining list to `lib/portal_data.js` with a SuiteQL query, **limited to subsidiary 11** (this NetSuite account also holds Speedfreight and other companies, so without that filter SIB staff would see their records). Insurance Policy needs one NetSuite permission added to the integration role first (it currently answers 403).

### A3. Search and filters that look at everything
**The problem:** search and the Motor / Non-Motor / rep buttons only look at the 25 rows on screen. The rep names are typed into the code.
**The task:** send the search text, date range and filters to the server and add them to the SuiteQL query (as parameters, never pasted into the SQL text). Open each list on the last 30 days so it's fast, with a date picker to go further back. Fill the rep / insurer / class filter options from NetSuite.

### A4. Open the full record, not just the list row
**The problem:** when you open a record, the portal only shows the few columns it had in the list. Some fields are made up (sales rep "K. Dowlut", quotation expiry "10/09/2026", cover lines worked out from the premium).
**The task:** add a `getRecord` operation per record type that loads the whole NetSuite record (header fields + lines + related records) and fill the detail screen from it. Remove every made-up value.

### A5. Copy what NetSuite's browser-side scripts check
**Why:** when the portal saves a record, NetSuite runs the **User Event** scripts (the ones marked UE), but **not** the **Client** scripts (marked CS). Client scripts only run in NetSuite's own browser form. SIB has several, and the portal must repeat their checks itself:

| Record | Client script in NetSuite | What the portal must repeat |
|---|---|---|
| Lead | SFL \| CS \| Lead Name Duplications | Warn when a lead with the same name already exists |
| Opportunity, Quotation, PO, Invoice | ITBS \| CS \| Set new amount | Recalculate the amount the same way when lines change |
| Endorsement | ITBS \| CS \| Set Difference Endorsement | Work out the difference in sum insured / premium |
| Risk Assessment | ITBS \| CS \| Get Risk Profile Lines | Load the questions for the chosen risk profile |
| Credit Memo | ITBS \| CS \| Credit Memo Validation | Same validation before saving |
| Invoice | ITBS \| CS \| Disable Due Date Field | Don't let the user change the due date |

Before building each form, open the script file in the File Cabinet and copy its rules into the portal's server code.

### A6. Use the same buttons ITBS already built in NetSuite
SIB's NetSuite already has buttons added by ITBS scripts. The portal's buttons should **do the same thing**, ideally by calling the same code, not a new copy:

| Record | NetSuite script | Button it adds |
|---|---|---|
| Customer | ITBS \| UE \| BTN \| Customer | Print (client / CIF printout) |
| Customer | ITBS \| UE \| On Hold Btn / Un Hold Customer | Put a client on hold / take off hold |
| Prospect | ITBS \| UE \| PROSPECT \| BTN | Prospect button (check what it does, likely Print CIF / convert) |
| Specification Slip | ITBS \| UE \| Specification slip modal | The pop-up used to fill cover details |
| Quotation (Estimate) | ITBS \| UE \| Create PO Btn | **Create Placing Order** |
| Endorsement | ITBS \| UE \| Cover Detail Btn / Set Fleet Detail Btn | Edit cover details, edit fleet vehicles |
| Endorsement | TBS \| UE \| Update Policy From Endorse | Updates the policy when the endorsement is saved (runs by itself) |
| Invoice / Credit Memo | ITBS \| UE \| Display E-Inv Button + E-Invoice Handler | Send the invoice to MRA (e-invoicing) |

### A7. Who can do what, checked on the server
**The problem:** the Roles & Permissions screen is a fixed table in the code, and "can approve" is only checked in the browser. The server only checks that someone is signed in.
**The task:** add tick-boxes to the **SIB Portal Role** record (`customrecord_itbs_smp_role`) for each record type: *View*, *Create*, *Edit*, plus special rights (*Set slip Won*, *Approve CRA*, *Issue policy*, *Accept payment*). Read them at sign-in and check them in every server operation. Hide buttons the user can't use (a view-only role sees no *New* button). Also decide each role's scope, for example a CSO sees only their own clients and a Team Leader sees the team's.

### A8. History on every record
**The problem:** the server already writes every portal action to **SIB Portal Audit Log**, but the Audit Trail screen only shows what happened in your browser since you opened it, and it empties on refresh.
**The task:** read the audit log from NetSuite. Show it on the Audit Trail screen with filters, and as a side panel on each record ("who did what on this record and when"), adding NetSuite's own system notes (field X changed from A to B).

### A9. Printing, emailing and notes
- **Print:** use NetSuite's own PDF templates (the same printout as in NetSuite), shown in a preview with Print and Download. Today *Print CIF* and *Print Quotation* only show a message.
- **Email:** send a record's PDF to the client or insurer from NetSuite, so the email is saved on the record's *Communication* tab.
- **Notes and activities:** add a note, log a call, create a task, on any record. Leads already show activities, but read-only.

### A10. Links that survive a refresh
Put the open screen and record in the web address (for example `#/policies/POL-SIB-512`) so refresh, back and shared links work. Show a breadcrumb trail (Dashboard › Policies › POL/SIB/512).

---

## Part B. How approvals work at SIB (not the same as Omnicane)

Omnicane uses a custom approval engine built inside its portal. **SIB doesn't need one, because SIB already has approvals set up in NetSuite.** The portal should use them.

What exists in SIB NetSuite today:

| What gets approved | How NetSuite does it | Who approves | Waiting now |
|---|---|---|---|
| **Placing Orders** (Purchase Orders to insurers) | **SuiteApprovals** rule *SIB Placing Slip Approval* (amount 0 and up, one level) | NetSuite group **SIB Placing Slip Motor**: any member can approve | 6 pending, 22 rejected |
| **Internal Purchase Orders** (SIB buying for itself) | SuiteApprovals rule *SIB Internal Purchase Order Approval* | Group **SIB Purchase Order Internal** | (in the same PO counts) |
| **Journals** | SuiteApprovals rule *SIB Journal Approval* | One employee (Bryan Yip Sing Cheung) | 298 pending, 875 rejected |
| **Client Risk Assessments** | Fields on the Risk Assessment record (*Approval Status*, *Next Approver*, *Reject Reason*), driven by the script *ITBS \| UE \| Risk Assessment* | The next approver set on the record | 10 pending (all High risk) |

Two notes:
- The *Invoice Approval Chain / Config / Level* records belong to **Speedfreight** (another company in the same account), not SIB. SIB invoices are not approved.
- The approval matrix named in this repo's `lib/constants.js` (`customrecord_itbs_app_rule_matrix`) **does not exist in SIB's account**. Remove it from the plan.

**What the Approvals screen must do:**
1. **List what's waiting for me.** Placing Orders and internal POs where `approvalstatus` = Pending Approval and I'm in the approver group named on the rule (or I'm a delegate, since SuiteApprovals has its own delegation screen). Risk Assessments where *Approval Status* = Pending and *Next Approver* = me. Show the amount, client, insurer, who asked, and how long it has been waiting.
2. **Approve / Reject by pressing NetSuite's own button.** SuiteApprovals puts Approve / Reject buttons on the record through a workflow. From the portal, press that same button with `N/workflow.trigger` (record, workflow id, button action id), so SuiteApprovals writes its own history, emails and locks exactly as it does in NetSuite. Don't just change the status field, because that skips SuiteApprovals. Find the workflow and button ids in the sandbox first.
3. **Ask for a reason on Reject.** SuiteApprovals has a reject-reason step. Capture the reason in the portal and pass it along.
4. **Show the history.** Read SuiteApprovals' *Approval History* records for the transaction and show who approved or rejected, when, and why.
5. **Risk Assessment approve / reject:** set the fields the same way the ITBS script expects (open `ITBS | UE | Risk Assessment` to confirm what it does on approval: it probably clears Next Approver and updates the client's "CRA Completed").
6. **Nice to have:** a delegation shortcut that opens SuiteApprovals' own *Approval Delegation* page, and approve from the email link (SuiteApprovals already sends emails with links).

---

## Part C. Screen by screen

### C1. Sign-in
**What it's for:** let SIB staff in safely, without a NetSuite login.
**Today:** password + optional Google Authenticator, a cookie that lasts 2 days. A demo role picker.
**Tasks:**
1. **Hide the demo role picker** in the live portal so nobody can pick a role they don't have.
2. **Lock the account after several wrong passwords** (for example 5), unlock after 15 minutes or by an admin. Every failed and successful sign-in goes into the audit log.
3. **Sign out after inactivity** (for example 1 hour, as Omnicane does), with a warning a few minutes before.
4. **Forgot password:** send a one-time link by email that lets the user set a new password. Force a password change on first sign-in.

**Nice to have:** "last signed in on … from …" after login.

### C2. Dashboard
**What it's for:** the first screen each morning, showing what needs doing and how the business is going.
**Today:** every number comes from the sample rows. "+18% on August" and "Oldest is 2 days old" are typed in. The target is a fixed number.
**Tasks:**
1. **One server call that returns all dashboard figures** from NetSuite (subsidiary 11, and only the user's own book if their role is limited):
   - Premium placed this month and this year (policies by start date).
   - Placing orders waiting for approval: count and the oldest.
   - Money clients owe: open invoice balance (469 open today), split by age (0–30, 31–60, 61–90, 90+ days).
   - Open claims.
   - **Policies to renew:** ending in the next 30 / 60 / 90 days (129 / 134 / 169 today).
   - Open opportunities (989 in progress) and specification slips still *Submitted* (2,381).
2. **Make every number clickable.** It opens the matching list already filtered (for example "Renewals – next 30 days"), with a chip to clear the filter.
3. **"Needs your attention" from real rules:** placing orders waiting more than 2 days, slips submitted with no insurer answer after X days, overdue invoices on my clients, CRAs waiting for approval, policies ending this month that have no renewal started.
4. **Target from NetSuite**, per rep or for the team (NetSuite sales quota, or a small custom record), instead of the fixed number.

**Nice to have:** this year vs last year, a Team Leader view by rep, and a "Lead → Policy → Paid" tracker showing where cases get stuck.

### C3. Notifications
**What it's for:** tell each user what changed that concerns them.
**Today:** 5 messages typed into the code.
**Tasks:**
1. **Build the list from NetSuite for the signed-in user:** approvals waiting for me, my placing orders or CRAs approved or rejected, my clients' policies ending soon, my clients' invoices now overdue, claims on my clients updated.
2. **Read / unread** stored in NetSuite (a small custom record per notification), a count on the sidebar, *Mark all read*, and a click opens the record.

**Nice to have:** a daily email summary, and a scheduled script that sends renewal reminders at 60 / 30 / 7 days.

### C4. Approvals
**What it's for:** one place to approve or reject what's waiting on you.
**Today:** cards from the sample data. Buttons work only in demo mode.
**Tasks:** everything in **Part B**: list what's waiting from SuiteApprovals and the Risk Assessment fields, approve / reject by pressing NetSuite's own button, reason on reject, history. Add tabs for *Placing Orders*, *Internal POs*, *Risk Assessments* (and *Journals* for the Accounts role, if SIB wants them in the portal).

### C5. Leads
**What it's for:** capture a new enquiry (person or company) and follow it until it becomes an opportunity.
**Today:** the most finished screen. A real list, create a lead with the right fields for company or individual, change its status, see its opportunities and activities, attachments.
**Tasks:**
1. **Convert to Opportunity, for real.** The user presses *Convert to Opportunity* on a qualified lead and fills in: policy class, motor / non-motor, expected close date. The server creates a NetSuite **Opportunity** for this lead (sales rep, department, location copied from the lead), and the portal opens the new opportunity.
2. **Duplicate check before saving a new lead,** because NetSuite's duplicate-name check is a client script and doesn't run from the portal (see A5). Check name, NIC / passport, BRN, email and mobile. If a match exists, show it and let the user open it instead.
3. **Edit the lead.** Today only the status can change. Let the user edit the other fields the create form already supports (same allowed-field list in `portal_leads.js`).
4. **Log a call / send an email / add a task** from the lead (see A9). They appear in the lead's Activities.
5. **Mark as lost** with a reason. **Reassign** to another sales rep (Team Leader only).
6. **Remove or fill the empty columns.** "Line of business" and "Readiness" are always empty because those fields aren't used in NetSuite. Either drop them or agree with SIB on a field to use.

**Nice to have:** board view by status (drag a card to change it), import leads from a spreadsheet, automatic follow-up task two days after creation.

### C6. Opportunities
**What it's for:** a client wants cover. Record what they want and track the chance of winning it.
**Today:** real list. The detail screen only shows list columns. Linked slips and quotations are sample data. The sales rep is typed in.
**Tasks:**
1. **Open the full opportunity** (A4): sales rep, client, policy class, motor / non-motor, vehicle (`custbody_itbs_ins_opportunity_vehicle`), cover type wanted, sum insured, probability, expected close.
2. **Show the real linked records:** specification slips and quotations raised from this opportunity.
3. **Create Specification Slip.** The user presses it, and the server creates a NetSuite **Specification Slip** (`customsale_itbs_ins_specif_slip`) linked to the opportunity, with client, class and vehicle copied, then opens it for the cover details.
4. **New / edit opportunity form** saved to NetSuite (today the form exists but only saves in demo).
5. **Close as lost** with the lost reason (NetSuite's win/loss reason).

**Nice to have:** pipeline board by status, weighted pipeline per rep.

### C7. Specification Slips
**What it's for:** describe the risk and covers so insurers can quote, then mark which insurer won.
**Today:** sample data. The perils, construction and security text is invented, and the cover lines are calculated from the premium.
**Tasks:**
1. **Real list and record** from NetSuite (6,066 slips: 2,381 Submitted, 3,685 Won), with the real cover lines (*Specification Covers* / *Cover Details*: cover, sum insured, rate, premium) and the real perils / construction / security fields.
2. **Create / edit slip.** Copy what NetSuite's *Specification slip modal* does for cover details (A6) and save to NetSuite. *Set Specification Cover on Header* runs by itself on save.
3. **Set as Won.** The user picks the winning insurer and premium, and the slip status becomes Won in NetSuite.
4. **Create Quotation** from a Won slip. The server creates the NetSuite **Quotation (Estimate)** linked to the slip and the opportunity, with the premium lines.

**Nice to have (big win):** **send the slip to several insurers and compare their answers.** Email the slip PDF to 3–4 insurers, type in (or upload) each insurer's premium, excess and conditions, see them side by side, pick the winner. This is the idea of Omnicane's RFQ screen, applied to insurers. Later, a small insurer portal where insurers type their own quotes.

### C8. Quotations
**What it's for:** the price you give the client, which becomes the placing order once accepted.
**Today:** real list. The detail screen has typed-in expiry, probability, lead source and "created by". Lines are fake *PREMIUM / LEVY*. Stage is always "Processed".
**Tasks:**
1. **Open the full quotation** with its real lines (premium, levy, fees, tax), expiry date, sales rep, created by.
2. **Create Placing Order.** The same as NetSuite's *Create PO* button (`ITBS | UE | Create PO Btn`). Find what that button calls and call the same thing, so the PO is built exactly as in NetSuite (insurer, premium, brokerage, links back to the quotation). Then open the new placing order.
3. **Print Quotation** with NetSuite's quotation PDF template (A9).
4. **Email the quotation to the client** with the PDF attached, saved on the record.

**Nice to have:** quote-expiry reminder, revised quotation (copy to a new version), client accepts online through a link.

### C9. Client Risk Assessment (CRA)
**What it's for:** the compliance check on each client (Low / Medium / High risk) before placing cover. High risk needs approval.
**Today:** sample data. The recommendation is a fixed sentence.
**Tasks:**
1. **Real list and record** from *Risk Assessment* (2,132 records): client, date, review type (On-boarding / Periodic Review), profile, total score, risk level, assessor note, approval status, next approver.
2. **New assessment form.** The user picks the client and risk profile. The portal loads the questions for that profile (copy *Get Risk Profile Lines*, A5), the user answers, and the server saves. NetSuite's *ITBS | UE | Risk Assessment* works out the score and level and sends High risk for approval.
3. **Approve / reject** from the Approvals screen (Part B).
4. **Mark the client "CRA Completed"** when approved, if NetSuite's script doesn't already do it (check).
5. **Periodic review:** list clients whose review is due (by the *Interval Review* / *Date of Review* fields) and let the user start the review from there.

**Nice to have:** warn on the placing order screen when the client's CRA is missing, pending or High risk.

### C10. Prospects / CIF
**What it's for:** a lead that has an opportunity becomes a prospect. The CIF (Client Information Form) holds their full details.
**Today:** real list. Address, DSU and CIF status always show "-" or "Pending". *Print CIF* only shows a message.
**Tasks:**
1. **Open the full prospect:** contact details, addresses, KYC fields, PEP / blacklisted flags, CRA status, linked opportunities.
2. **Print CIF.** Do what NetSuite's prospect / customer print button does (`ITBS | UE | PROSPECT | BTN`, `ITBS | UE | BTN | Customer`) and show the PDF.
3. **Edit prospect details** and save to NetSuite.
4. **KYC documents:** a checklist per client type (individual: NIC, proof of address; company: BRN, certificate of incorporation, directors' IDs), each with an upload and a "received" tick.
5. **Drop or confirm the DSU part.** The DSU record has 0 records in SIB, so confirm with SIB whether it is still used before building it.

**Nice to have:** read the NIC / BRN certificate from an uploaded photo to fill fields.

### C11. Clients (new screen, important)
**What it's for:** everything about one client on one page. Today the information is spread across 13 screens.
**Tasks:**
1. **Client list** (customers of subsidiary 11) with search.
2. **Client page** with tabs: details & KYC, CRA, **policies** (with end dates), quotations, endorsements, claims, invoices & balance, payments, notes & emails, documents.
3. **Put on hold / take off hold,** the same as NetSuite's *On Hold* buttons (A6).
4. **Statement of account:** print or email what the client owes.

### C12. Placing Orders
**What it's for:** place the risk with the chosen insurer. It goes for approval before the insurer is billed.
**Today:** sample data. Next approver and approval limit are typed in. Commission uses one fixed rate.
**Tasks:**
1. **Real list and record** (Purchase Orders of subsidiary 11: insurer, client, class, premium, brokerage, sum insured, status). Show **only placing slips** here, not SIB's own internal POs. Use the same rule SuiteApprovals uses to tell them apart (saved searches 4946 / 4947).
2. **Approval** through SuiteApprovals (Part B). The record shows the real status, who it's waiting on (the *SIB Placing Slip Motor* group) and the history.
3. **Real commission:** show the brokerage from the PO's *Brokerage Commission* field, or from *Commission Definition / Commission Rates* (confirm with SIB which one is right), and the net amount due to the insurer.
4. **Email the placing slip to the insurer** with the PDF, once approved.
5. **Create Vendor Bill** once approved: turn the PO into a bill in NetSuite (record transform) and open it.

### C13. Vendor Bills (insurer bills)
**What it's for:** what SIB owes each insurer for the policies placed.
**Today:** 2 sample rows.
**Tasks:**
1. **Real list and record** (1,162 open for SIB) with the PO it came from, amounts, due date, paid or not.
2. **Create from an approved placing order** (task 5 of C12).
3. **Pay an insurer:** one bill payment covering several bills of the same insurer, using NetSuite's own Bill Payment.

**Nice to have:** upload the insurer's debit note PDF and let OCR + AI fill the bill (the idea of Omnicane's Quick Capture).

### C14. Policies
**What it's for:** the policy issued by the insurer, the heart of the business.
**Today:** not live (permission missing). 3 invented rows.
**Tasks:**
1. **Get the permission** "Transactions → Insurance Policy" added to the integration role.
2. **Real list** (3,572 in force): client, insurer, insurer's policy number (`otherrefnum`), class, type, start / end date, sum insured (`custbody_itbs_ins_insured_value`), premium, renewable flag, cancelled or not.
3. **Full policy page** linked to its opportunity, quotation (`custbody_itbs_sib_quotation_ref`), placing order (`custbody_itbs_ins_placing_order_po`) and vehicle, with tabs for endorsements, claims, invoices, payments and documents.
4. **Issue Policy** from the placing order / bill: create the NetSuite Insurance Policy with everything copied across.
5. **Create the client invoice** from the policy.
6. **Cancel policy:** tick *Cancel Policy*, set the cancel date and reason (`custbody4` holds the reason today, so confirm with SIB), and create the credit note if money is due back.
7. **Print the policy schedule / cover note.**

### C15. Renewals (new screen, very important)
**What it's for:** don't lose clients when their policy ends. 432 policies end in the next 90 days.
**Tasks:**
1. **Renewals list:** renewable policies (`custbody_itbs_ins_renew_flag`) ending in the next 30 / 60 / 90 days, plus ones already past their end date and not renewed. Show the client, insurer, premium and sales rep.
2. **Status per policy:** *To contact → Quote sent → Renewed → Lost*, using the existing *Renewal* tick (`custbody_itbs_abc_renewal_check`) plus a renewal status field if SIB agrees.
3. **Renew button:** creates the renewal opportunity (or specification slip) already filled from the old policy (same client, insurer, cover, vehicle, sums insured) for the sales rep to update and send.
4. **Reminders** to the sales rep at 60 / 30 / 7 days, and optionally a renewal notice email to the client.

### C16. Endorsements
**What it's for:** a change to a live policy (change of vehicle, laid-up notice, sum insured change, cancellation…).
**Today:** sample data. No link to the policy.
**Tasks:**
1. **Real list and record** (617 records): policy, client, insurer, endorsement type and reason, status, start / effective / expiry dates, old and new sum insured, premium difference, vehicle details.
2. **Create from the policy:** the user opens a policy and presses *New Endorsement*. The form is filled from the policy, the user changes what's different, and the portal works out the difference as NetSuite's *Set Difference* script does (A5).
3. **Cover details and fleet vehicles:** edit them as NetSuite's *Cover Detail* and *Fleet Detail* buttons do (A6).
4. **Save to NetSuite.** NetSuite's own scripts then update the policy and its cover details by themselves (*Update Policy From Endorse*, *Update Cover Details*).
5. **Bill the difference:** extra premium becomes an invoice, a refund becomes a credit note (and the matching insurer bill or credit). Confirm with SIB how they do it today (the record has *SIB Vendor Credit* / *Vendor Endo Positive* fields).

### C17. Claims
**What it's for:** help a client claim from the insurer after an accident or loss, and follow it until paid.
**Today:** sample data. The documents list and the handler are invented.
**Tasks:**
1. **Real list and record** (655 claims): client, policy, insurer, vehicle / fleet vehicle, date and place of loss, what happened, driver, third party, surveyor, repair garage and estimate, liability, excess, amount payable, settled date.
2. **New claim from the policy:** first notice of loss, with the policy, client and vehicle filled in automatically.
3. **Status updates** through the claim's stages (surveyor date, authorisation, repairs, settled), using the real dates on the record.
4. **Documents checklist:** claim form, police report, driving licence, estimates, photos, each uploaded and ticked when received, with a "missing documents" reminder.

**Nice to have:** claim photos from a phone, claims report per insurer.

### C18. Customer Invoices
**What it's for:** bill the client for the premium.
**Today:** sample data.
**Tasks:**
1. **Real list and record** (469 open for SIB) with the policy, amount, balance, due date and days overdue.
2. **Create from the policy** (task 5 of C14).
3. **Accept Payment:** turn the invoice into a NetSuite Customer Payment (amount, method, reference, date) and open it.
4. **Send to MRA (e-invoice):** the same as NetSuite's *E-Invoice* button, and show the MRA status / QR code on the invoice.
5. **Print and email** the invoice. Show any dunning (reminder) level NetSuite already gives it.

### C19. Payments
**What it's for:** money received from clients.
**Today:** sample data.
**Tasks:**
1. **Real list and record** (4,111 for SIB) with the invoices each payment paid.
2. **Print / email the receipt.**
3. **Refunds and credit notes** view (43 open credit notes, 50 refunds) for the Accounts role.

### C20. Reports
**What it's for:** monthly figures for managers.
**Today:** figures from sample data, including a made-up calculation.
**Tasks:**
1. **Use the same real figures as the Dashboard** and remove the made-up calculation.
2. **Standard reports, each with filters and a CSV / PDF download:** production (premium and brokerage by month, class, insurer, rep), renewals (due, renewed, lost), money owed by clients by age, money owed to insurers, claims register, pipeline by rep.
3. **Use NetSuite's own reports and saved searches** where SIB already has them, instead of rebuilding them.

### C21. Audit Trail
**What it's for:** prove who did what.
**Tasks:** A8: read the real audit log with filters (user, record, date, success / failure), plus the side panel on each record.

### C22. Roles & Permissions
**What it's for:** let an admin see and set what each role can do.
**Tasks:**
1. **Show the real SIB Portal Role records** and their tick-boxes (A7), instead of the fixed table.
2. **Admin can change the boxes and give people access** (SIB Portal Access records) from the portal. Every change goes into the audit log.

---

## Part D. Order to build in

1. **A1, A2, A4, A7:** buttons that work, real data, full records, server-side permissions.
2. **Leads → Opportunity → Specification → Quotation** (C5–C8), because Leads already works.
3. **Approvals with SuiteApprovals** (Part B) and **Placing Orders** (C12), then **CRA** (C9).
4. **Policies** (C14), **Renewals** (C15), **Clients** (C11).
5. **Dashboard, Notifications, Reports** (C2, C3, C20) on real figures.
6. **Invoices, Payments, Vendor Bills** (C18, C19, C13).
7. **Endorsements, Claims** (C16, C17), then printing / emails / history (A8, A9).
8. Extras: insurer quote comparison, OCR on debit notes, AI assistant, phone layout.

## Questions to settle with SIB

1. Commission: use the **Brokerage Commission** field on the placing order, or the **Commission Rates** record?
2. Is the **DSU** record still used (it has no records)?
3. How are endorsement premium differences billed today: an invoice / credit note to the client, plus a bill / credit to the insurer?
4. Should **Journals** approval be in the portal for the Accounts role, or stay in NetSuite?
5. Which field holds the **cancellation reason** on a policy (`custbody4` is used today)?
