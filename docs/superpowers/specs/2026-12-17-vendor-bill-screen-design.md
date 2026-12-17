# Vendor bill screen from a placing order - design

## Intent
Create Vendor Bill opens a pre-filled bill to check and complete. Nothing is saved until Save.

## When the button shows (unchanged)
Placing order is approved and still waiting to be billed, and the role can create vendor bills.

## Screen
- Primary information: Debit note number (required), Policy number (required), Vendor (fixed),
  Date (today), Due date, Memo (from the placing), Customer (fixed).
- Classification: Subsidiary and Currency (fixed).
- Items: the placing's lines with description and tax code (fixed) and rate (editable), with total.
- Save creates the bill and opens it. Cancel returns to the placing.

## Rules
The server rechecks on Save that the placing is approved, not yet billed, and the role may create bills.

## Field mapping
Debit note number = tranid; Policy number = custbody_itbs_sib_reference_debit_no;
Customer = custbody_itbs_ins_customer_insured.

## Approaches
- A. Screen in the portal (chosen). B. NetSuite's own screen: less work, needs NetSuite logins.

## Out of scope
Adding or removing lines, expenses, withholding tax, attachments, editing existing bills.

## Testing
In SFL/SIB SB: create one bill from an approved placing and compare it with the placing.
