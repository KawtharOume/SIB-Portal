/**
 * SIB Lead Form - hides the Default Shipping column of the Address list.
 *
 * Enhancement register ENH-013 / ENH-031: "Remove Default Shipping from the
 * Address tab". The form layout can hide tabs and fields but not a single
 * column of the Address list, so it is hidden here when the form loads.
 * Only the column is hidden: the value is kept, and the portal still sets
 * new leads' address as default billing and shipping.
 *
 * Deployed on the Lead record (script customscript_itbs_ue_sib_lead_form).
 *
 * @NApiVersion 2.1
 * @NScriptType UserEventScript
 * @NModuleScope SameAccount
 */
define(['N/ui/serverWidget', 'N/log'], (serverWidget, log) => {

  /** Internal id of the "SIB Lead Form" entry form (custform_itbs_sib_lead_form). */
  const SIB_LEAD_FORM = 1188;

  function beforeLoad(context) {
    if (!context.form) return;
    if (Number(context.newRecord.getValue({ fieldId: 'customform' })) !== SIB_LEAD_FORM) return;
    try {
      const addresses = context.form.getSublist({ id: 'addressbook' });
      const column = addresses && addresses.getField({ id: 'defaultshipping' });
      if (column) column.updateDisplayType({ displayType: serverWidget.FieldDisplayType.HIDDEN });
    } catch (err) {
      // Never block the lead from opening over a layout tweak.
      log.error({ title: 'itbs_ue_sib_lead_form: could not hide Default Shipping', details: err });
    }
  }

  return { beforeLoad };
});
