# Risk Approvals page - design

## Intent
Give each Next Approver one place to see the risk assessments waiting on them and approve or reject them.
Rejecting requires a reason.

## The page
- New sidebar item "Risk Approvals" under Overview, with a count of items waiting on the signed-in user.
- List: ID, client, score, risk level, assessment date. Pending assessments only.
- Review view (click a row): client, review type, risk profile, total score, risk level, assessor note,
  and each risk factor with its category and score.
- Approve: confirm, then save. Reject: reason required (max 300 characters).
- After a decision, return to the list and refresh the count.

## Rules
- Shown to users whose portal role has the "approve risk assessment" right.
- A user sees only assessments where Next Approver is them, whatever their record scope.
- The server refuses a decision from anyone else, including from the existing buttons on the
  assessment record page. An assessment with no Next Approver cannot be decided in the portal.
- Approve stays blocked while any risk line is unscored.

## Reuse
- Decision logic: decideCra in lib/portal_actions.js (status, reject reason, CRA Completed tick).
- Subsidiary filter: Safelane Insurance Brokers, as on the other lists.

## Changes
- lib/portal_data.js: query for pending assessments by Next Approver.
- suitelet/itbs_sl_portal_data.js: operations for the queue and the review view.
- lib/portal_actions.js: Next Approver check.
- ui/portal.html: sidebar item, list, review view, route #/riskapprovals.

## Approaches
- A. Separate page (chosen): matches the request; one screen to review and decide.
- B. Second tab on Approvals: less work, but not a new page.
- C. Review view only, from the Risk Assessment list: smallest, but no queue.

## Out of scope
Emails, delegation, choosing the Next Approver, placing order approvals.

## Testing
In SFL/SIB SB after deployment: approve one, reject one (check reason, and that the client is
blacklisted and deactivated), and try as a user who is not the Next Approver.
