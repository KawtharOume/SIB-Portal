# Risk Approvals Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A Risk Approvals page where the Next Approver approves or rejects pending risk assessments.
**Architecture:** Server rule first (lib), then two Suitelet ops, then the UI page in ui/portal.html.
**Tech Stack:** SuiteScript 2.1, plain HTML/JS; Node `node:test` with a small `define` shim and mocked N/ modules.
**Spec:** docs/superpowers/specs/2026-12-16-risk-approvals-page-design.md

## Global Constraints
- Only the Next Approver, with the approveCra right, can see in the queue or decide an assessment.
- Reject reason required, max 300 characters. Approve blocked while a risk line is unscored.
- Queue ignores record scope; subsidiary stays Safelane Insurance Brokers (11).
- Do not commit `desktop.ini`. Push only when Kawthar says so.

## Review Focus
- Empty Next Approver: nobody can decide.
- Assessment already decided in another tab or in NetSuite: the decision is refused.
- Approver with "own records" scope still sees and opens their queue.
- Reason made of spaces only: refused.
- Double click on Approve/Reject: one decision (buttons disabled while busy).

## Task 1: Next Approver rule
**Files:** Modify lib/portal_data.js (cra sql/shape), lib/portal_actions.js (available); Create tests/amd.js, tests/risk_rule.test.js
**Produces:** cra rows carry `nextApproverId: number` (0 when empty).
- [ ] Test `offers approve and reject only to the next approver`: row {status:'Pending Approval', nextApproverId:5}; p.userId 5 gives keys ['approveCra','rejectCra']; p.userId 6 gives []; nextApproverId 0 gives [].
- [ ] Test `refuses run from another user`: `run('cra', row, 'approveCra', {}, {userId:6, approveCra:true}, user)` throws /not available/.
- [ ] Test `refuses a decided assessment` (status 'Approved') and `refuses a blank reason` ('   ' throws /Give a reason/).
- [ ] Run `node --test tests/` (FAIL), implement, run again (PASS), commit.

## Task 2: Queue and review operations
**Files:** Modify lib/portal_data.js, suitelet/itbs_sl_portal_data.js; Create tests/risk_queue.test.js
**Produces:** `myRiskApprovals(p): Row[]` (empty without approveCra or userId);
op `riskApprovals` -> Row[]; op `riskReview {id}` -> Row plus `reviewType`, `lines:[{risk, category, score}]`;
decisions reuse op `action` (resource 'cra'), with findRow falling back to the queue when record scope hides the row.
- [ ] Test `queue filters on pending and next approver`: SQL params include the user id; SQL contains the status 'Pending Approval'; no record-scope condition.
- [ ] Test `no rights, no rows`: returns [] and runs no query.
- [ ] Test `review refuses an id outside the queue`: throws /not waiting for your approval/.
- [ ] Run (FAIL), implement, run (PASS), commit.

## Task 3: Page
**Files:** Modify ui/portal.html
**Consumes:** ops `riskApprovals`, `riskReview`, `action`.
- [ ] Sidebar item "Risk Approvals" under OVERVIEW with count, only with approveCra; route `#/riskapprovals` and `#/riskapprovals/<id>`.
- [ ] List (ID, client, score, risk level, date), review view (spec fields and risk lines), empty state.
- [ ] Approve with confirm; Reject dialog with required reason (maxlength 300); then back to list and reload.
- [ ] Demo mode (not live) shows sample pending assessments so the page can be opened outside NetSuite.
- [ ] Verify in a browser with demo data: list, review, reject without reason blocked; screenshot. Commit.
