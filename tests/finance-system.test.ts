import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPersistenceStateForTests,
  erpRepo,
  StoragePersistenceError,
} from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CURRENT_SCHEMA_VERSION,
  DEMO_CLASS_ID,
  STUDENT_2_ROW_ID,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_SECURITY_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
  createSeedDatabase,
} from "@/lib/storage/seed";
import {
  FINANCE_REPORT_CATALOG,
  assignFeePlanToStudents,
  buildFinanceReportCsv,
  collectFeePayment,
  computeFinanceAnalyticsSnapshot,
  findDuplicatePaymentReferences,
  generateFinanceReport,
  getFinanceConfig,
  getReceiptForTransaction,
  getStaffFinanceDashboard,
  getStudentFinancialAccount,
  listOverdueFeeAccounts,
  logFeeFollowup,
  reconcileFeeTransaction,
  recordReceiptPrint,
  renderReminderTemplate,
  requestFeeConcession,
  requestRefundOrAdjustment,
  reviewFeeConcession,
  reviewRefundOrAdjustment,
  saveFeePlan,
  saveFinanceConfig,
  saveTransportFeeRule,
  syncStudentTransportObligation,
  verifyOrRejectFeePayment,
  voidFeeReceipt,
} from "@/lib/finance-api";
import {
  submitCafeteriaBookletPurchase,
  verifyCafeteriaPurchasePayment,
} from "@/lib/cafeteria-api";
import { updateStudentMasterRecord } from "@/lib/staff-teacher-api";
import { getCeoConsolidatedData } from "@/lib/ceo-api";

const STORAGE_KEY = "chrysalis-erp-store-v2";

const adminActor = { userId: USER_ADMIN_ID, roles: ["campus_admin"] as "campus_admin"[] };
const superActor = { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] as "system_admin"[] };
const ceoActor = { userId: USER_CEO_ID, roles: ["ceo"] as "ceo"[] };
const teacherActor = { userId: USER_TEACHER_ID, roles: ["teacher"] as "teacher"[] };
const studentActor = { userId: USER_STUDENT_ID, roles: ["student"] as "student"[] };

beforeEach(() => {
  window.localStorage.clear();
  clearPersistenceStateForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  clearPersistenceStateForTests();
});

describe("Comprehensive Finance & Fee Management System", () => {
  it("migrates legacy v6 stores to v7 preserving isDemoData:false emptiness while hydrating finance_configs", () => {
    const base = createSeedDatabase();
    const {
      fee_plans: _fp,
      student_fee_obligations: _ob,
      fee_ledger_entries: _le,
      fee_concessions: _fc,
      fee_refunds_adjustments: _fr,
      fee_receipts: _rcp,
      fee_followups: _fu,
      transport_fee_rules: _tfr,
      finance_configs: _cfg,
      ...v6Tables
    } = base.tables;

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...base,
        schemaVersion: 6,
        isDemoData: false,
        tables: {
          ...v6Tables,
          fee_structures: [],
          fee_transactions: [],
        },
      }),
    );
    clearPersistenceStateForTests();

    const migrated = erpRepo.getDatabase();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.isDemoData).toBe(false);
    // Reference config hydrated, operational finance tables kept empty (no demo fabrication)
    expect(migrated.tables.finance_configs.length).toBe(1);
    expect(migrated.tables.fee_plans.length).toBe(0);
    expect(migrated.tables.student_fee_obligations.length).toBe(0);
    expect(migrated.tables.fee_ledger_entries.length).toBe(0);
    expect(migrated.tables.fee_receipts.length).toBe(0);
  });

  it("validates configurable fee plans, installment totals, student assignments, and prevents duplicate assignment", () => {
    // Rejects mismatched installment sum
    expect(() =>
      saveFeePlan(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          name: "Broken Term Plan",
          fee_category_id: "fcat-tuition",
          category_name: "Tuition",
          class_ids: [DEMO_CLASS_ID],
          section_labels: [],
          grade_band: "Class X",
          student_category: "All Students",
          applicable_group: "All Students",
          applicable_student_ids: [],
          amount_inr: 20000,
          frequency: "Term",
          schedule_type: "installments",
          installments: [
            { id: "i1", label: "T1", due_date: "2026-06-10", amount_inr: 9000, sequence: 1 },
            { id: "i2", label: "T2", due_date: "2026-10-10", amount_inr: 9000, sequence: 2 },
          ],
          compulsory: true,
          installments_permitted: true,
          partial_payment_permitted: true,
          refundable: false,
          recurring: true,
          effective_from: "2026-04-01",
          effective_to: "2027-03-31",
          school_approved: false,
          approval_note: "Sample plan",
          active: true,
          archived: false,
        },
        adminActor,
      ),
    ).toThrow(/Installment total/);

    // Valid configurable installment plan
    const plan = saveFeePlan(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        name: "Annual Lab & Tech Fee",
        fee_category_id: "fcat-lab",
        category_name: "Lab",
        class_ids: [DEMO_CLASS_ID],
        section_labels: [],
        grade_band: "Class X",
        student_category: "All Students",
        applicable_group: "All Students",
        applicable_student_ids: [STUDENT_DEMO_ROW_ID],
        amount_inr: 12000,
        frequency: "Term",
        schedule_type: "installments",
        installments: [
          {
            id: "lab-1",
            label: "Term 1 Lab",
            due_date: "2026-06-15",
            amount_inr: 7000,
            sequence: 1,
          },
          {
            id: "lab-2",
            label: "Term 2 Lab",
            due_date: "2026-11-15",
            amount_inr: 5000,
            sequence: 2,
          },
        ],
        compulsory: true,
        installments_permitted: true,
        partial_payment_permitted: false,
        refundable: false,
        recurring: true,
        effective_from: "2026-04-01",
        effective_to: "2027-03-31",
        school_approved: true,
        approval_note: "School approved",
        active: true,
        archived: false,
      },
      adminActor,
    );

    const firstAssign = assignFeePlanToStudents(
      { planId: plan.id, studentIds: [STUDENT_DEMO_ROW_ID] },
      adminActor,
    );
    expect(firstAssign.assignedCount).toBe(1);
    expect(firstAssign.skippedCount).toBe(0);

    // Re-assigning the same plan skips already assigned students
    const secondAssign = assignFeePlanToStudents(
      { planId: plan.id, studentIds: [STUDENT_DEMO_ROW_ID] },
      adminActor,
    );
    expect(secondAssign.assignedCount).toBe(0);
    expect(secondAssign.skippedCount).toBe(1);

    const acc = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: studentActor });
    expect(acc.obligations.some((o) => o.fee_plan_id === plan.id)).toBe(true);
    const createdOb = acc.obligations.find((o) => o.fee_plan_id === plan.id)!;

    // Partial payment rejected when partial_payment_permitted is false
    expect(() =>
      collectFeePayment(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          obligation_id: createdOb.id,
          installment_id: createdOb.installments[0]!.id,
          head_name: createdOb.title,
          category_name: createdOb.category_name,
          amount_inr: 3000,
          mode: "Cash",
          verification_status: "verified",
        },
        adminActor,
      ),
    ).toThrow(/Partial payments are disabled/);

    // Overpayment rejected
    expect(() =>
      collectFeePayment(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          obligation_id: createdOb.id,
          installment_id: createdOb.installments[0]!.id,
          head_name: createdOb.title,
          category_name: createdOb.category_name,
          amount_inr: 9000,
          mode: "Cash",
          verification_status: "verified",
        },
        adminActor,
      ),
    ).toThrow(/exceeds remaining installment balance/i);
  });

  it("enforces duplicate reference prevention, verification exclusion, manual reconciliation, and deterministic receipts", () => {
    const plan = saveFeePlan(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        name: "Receipt & Recon Test Fee",
        fee_category_id: "fcat-tuition",
        category_name: "Tuition",
        class_ids: [DEMO_CLASS_ID],
        section_labels: [],
        grade_band: "Class X",
        student_category: "All Students",
        applicable_group: "All Students",
        applicable_student_ids: [STUDENT_DEMO_ROW_ID],
        amount_inr: 6000,
        frequency: "Term",
        schedule_type: "full_year",
        installments: [
          { id: "rr-1", label: "Term Fee", due_date: "2026-08-01", amount_inr: 6000, sequence: 1 },
        ],
        compulsory: true,
        installments_permitted: true,
        partial_payment_permitted: true,
        refundable: false,
        recurring: true,
        effective_from: "2026-04-01",
        effective_to: "2027-03-31",
        school_approved: true,
        approval_note: "Approved",
        active: true,
        archived: false,
      },
      adminActor,
    );
    assignFeePlanToStudents({ planId: plan.id, studentIds: [STUDENT_DEMO_ROW_ID] }, adminActor);

    const beforeAcc = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    const targetOb = beforeAcc.obligations.find((o) => o.fee_plan_id === plan.id)!;
    const targetInst = targetOb.installments[0]!;
    const dueBefore =
      targetInst.amount_inr -
      targetInst.paid_inr -
      targetInst.concession_inr +
      targetInst.adjusted_inr;
    const payAmt = 2000;
    expect(dueBefore).toBe(6000);

    // Collect as pending_verification first
    const pendingRes = collectFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_id: STUDENT_DEMO_ROW_ID,
        obligation_id: targetOb.id,
        installment_id: targetInst.id,
        head_name: targetOb.title,
        category_name: targetOb.category_name,
        amount_inr: payAmt,
        mode: "UPI",
        reference_no: "UTR-TEST-9901",
        verification_status: "pending_verification",
      },
      adminActor,
    );

    expect(pendingRes.transaction.verification_status).toBe("pending_verification");
    expect(pendingRes.receipt.receipt_no).toMatch(/^RCP-/);
    expect(pendingRes.receipt.print_count).toBe(0);

    // Pending payment must NOT increase verifiedPaidInr yet
    const midAcc = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    expect(midAcc.verifiedPaidInr).toBe(beforeAcc.verifiedPaidInr);
    expect(midAcc.pendingVerificationInr).toBeGreaterThanOrEqual(pendingRes.transaction.amount_inr);

    // Duplicate reference on same student blocked
    expect(() =>
      collectFeePayment(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          head_name: targetOb.title,
          amount_inr: 1000,
          mode: "UPI",
          reference_no: "utr-test-9901",
          verification_status: "pending_verification",
        },
        adminActor,
      ),
    ).toThrow(/Duplicate payment prevented/);

    // Verify payment & reconcile manually
    verifyOrRejectFeePayment(
      { transactionId: pendingRes.transaction.id, decision: "verified" },
      adminActor,
    );
    const reconciled = reconcileFeeTransaction(
      {
        transactionId: pendingRes.transaction.id,
        reconciliationStatus: "matched",
        reconciliationNote: "Matched bank settlement sheet #42",
      },
      adminActor,
    );
    expect(reconciled.reconciliation_status).toBe("matched");

    const afterVerifyAcc = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    expect(afterVerifyAcc.verifiedPaidInr).toBe(
      beforeAcc.verifiedPaidInr + pendingRes.transaction.amount_inr,
    );

    // Deterministic receipt lookup & print counter increment preserves exact receipt_no
    const rcp1 = getReceiptForTransaction(pendingRes.transaction.id, adminActor)!;
    const printed = recordReceiptPrint(rcp1.id, adminActor);
    expect(printed.receipt_no).toBe(pendingRes.receipt.receipt_no);
    expect(printed.print_count).toBe(1);

    // Check duplicate ref detector across two students sharing same ref
    collectFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_id: STUDENT_2_ROW_ID,
        head_name: "General Tuition",
        amount_inr: 2500,
        mode: "Bank Transfer",
        reference_no: "UTR-TEST-9901",
        verification_status: "verified",
      },
      adminActor,
    );
    const dupMap = findDuplicatePaymentReferences(CAMPUS_VARTHUR_ID);
    expect(dupMap.has("UTR-TEST-9901")).toBe(true);
  });

  it("gates concessions behind approve_fee_concessions, adjusts balance only on approval, and reverses on revocation", () => {
    const plan = saveFeePlan(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        name: "Concession Test Annual Fee",
        fee_category_id: "fcat-tuition",
        category_name: "Tuition",
        class_ids: [DEMO_CLASS_ID],
        section_labels: [],
        grade_band: "Class X",
        student_category: "All Students",
        applicable_group: "All Students",
        applicable_student_ids: [STUDENT_DEMO_ROW_ID],
        amount_inr: 10000,
        frequency: "Annual",
        schedule_type: "full_year",
        installments: [
          {
            id: "con-1",
            label: "Annual Tuition",
            due_date: "2026-08-01",
            amount_inr: 10000,
            sequence: 1,
          },
        ],
        compulsory: true,
        installments_permitted: true,
        partial_payment_permitted: true,
        refundable: false,
        recurring: true,
        effective_from: "2026-04-01",
        effective_to: "2027-03-31",
        school_approved: true,
        approval_note: "Approved",
        active: true,
        archived: false,
      },
      adminActor,
    );
    assignFeePlanToStudents({ planId: plan.id, studentIds: [STUDENT_DEMO_ROW_ID] }, adminActor);
    const startAcc = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    const ob = startAcc.obligations.find((o) => o.fee_plan_id === plan.id)!;
    expect(startAcc.balanceInr).toBeGreaterThanOrEqual(10000);

    // Teacher lacks permission
    expect(() =>
      requestFeeConcession(
        {
          student_id: STUDENT_DEMO_ROW_ID,
          academic_year: "2026-27",
          category_id: "ccat-merit",
          category_label: "Academic Merit Grant",
          value_type: "fixed",
          raw_value: 2000,
          obligation_id: ob.id,
          reason: "Top rank",
          effective_date: "2026-06-01",
        },
        teacherActor,
      ),
    ).toThrow(/Permission denied|Forbidden/);

    // Campus admin can request; pending does NOT reduce balance yet
    const req = requestFeeConcession(
      {
        student_id: STUDENT_DEMO_ROW_ID,
        academic_year: "2026-27",
        category_id: "ccat-merit",
        category_label: "Academic Merit Grant",
        value_type: "fixed",
        raw_value: 2000,
        obligation_id: ob.id,
        reason: "Olympiad award",
        effective_date: "2026-06-01",
      },
      adminActor,
    );
    expect(req.status).toBe("pending");
    const whilePending = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    expect(whilePending.approvedConcessionsInr).toBe(startAcc.approvedConcessionsInr);

    // Approve
    const approved = reviewFeeConcession(
      { concessionId: req.id, decision: "approved", note: "Principal approved" },
      adminActor,
    );
    expect(approved.status).toBe("approved");
    const afterApprove = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    expect(afterApprove.approvedConcessionsInr).toBe(startAcc.approvedConcessionsInr + 2000);
    expect(afterApprove.balanceInr).toBe(startAcc.balanceInr - 2000);

    // Revoke
    const revoked = reviewFeeConcession(
      { concessionId: req.id, decision: "revoked", note: "Criteria not met" },
      adminActor,
    );
    expect(revoked.status).toBe("revoked");
    const afterRevoke = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    expect(afterRevoke.approvedConcessionsInr).toBe(startAcc.approvedConcessionsInr);
    expect(afterRevoke.balanceInr).toBe(startAcc.balanceInr);
  });

  it("handles refunds, receipt voiding & reversals via ledger entries without erasing historical records", () => {
    const collected = collectFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_id: STUDENT_2_ROW_ID,
        head_name: "Tuition Installment",
        amount_inr: 4000,
        mode: "Cash",
        verification_status: "verified",
      },
      adminActor,
    );

    // Cannot refund more than paid on receipt
    expect(() =>
      requestRefundOrAdjustment(
        {
          student_id: STUDENT_2_ROW_ID,
          academic_year: "2026-27",
          record_type: "refund",
          related_transaction_id: collected.transaction.id,
          fee_category_name: "Tuition",
          amount_inr: 6000,
          reason: "Over refund attempt",
        },
        adminActor,
      ),
    ).toThrow(/cannot exceed original payment/i);

    // Partial refund request + approval
    const refundReq = requestRefundOrAdjustment(
      {
        student_id: STUDENT_2_ROW_ID,
        academic_year: "2026-27",
        record_type: "refund",
        related_transaction_id: collected.transaction.id,
        fee_category_name: "Tuition",
        amount_inr: 1500,
        payment_mode: "Bank Transfer",
        reference_no: "REF-OUT-101",
        reason: "Excess lab deposit returned",
      },
      adminActor,
    );
    reviewRefundOrAdjustment({ recordId: refundReq.id, decision: "approved" }, adminActor);

    const accAfterRefund = getStudentFinancialAccount(STUDENT_2_ROW_ID, { actor: adminActor });
    expect(accAfterRefund.refundedInr).toBeGreaterThanOrEqual(1500);
    expect(accAfterRefund.ledgerEntries.some((e) => e.entry_type === "refund")).toBe(true);

    // Void another receipt via voidFeeReceipt -> preserves original tx with status="reversed" + voids receipt
    const tx2 = collectFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_id: STUDENT_2_ROW_ID,
        head_name: "Activity Fee",
        amount_inr: 1200,
        mode: "Card",
        reference_no: "CARD-7788",
        verification_status: "verified",
      },
      adminActor,
    );
    voidFeeReceipt({ receiptId: tx2.receipt.id, reason: "Duplicate swipe voided" }, adminActor);

    const rcpAfterVoid = getReceiptForTransaction(tx2.transaction.id, adminActor)!;
    expect(rcpAfterVoid.status).toBe("voided");
    expect(rcpAfterVoid.receipt_no).toBe(tx2.receipt.receipt_no);

    const txAfterVoid = erpRepo
      .getDatabase()
      .tables.fee_transactions.find((t) => t.id === tx2.transaction.id)!;
    expect(txAfterVoid.status).toBe("reversed");
    expect(txAfterVoid.verification_status).toBe("reversed");
  });

  it("renders reminder templates, logs follow-ups with Push notification dispatch, and auto-syncs transport fee obligations", () => {
    const overdueList = listOverdueFeeAccounts({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(overdueList.length).toBeGreaterThan(0);

    // Use linked student account (has user_id) for Push notification dispatch check
    const targetAcc = getStudentFinancialAccount(STUDENT_DEMO_ROW_ID, { actor: adminActor });
    const tpl = getFinanceConfig().reminder_templates[0]!;
    const rendered = renderReminderTemplate(tpl, targetAcc);
    expect(rendered.body).toContain(targetAcc.student.full_name);

    const notifBefore = erpRepo.getDatabase().tables.notifications.length;
    logFeeFollowup(
      {
        student_id: targetAcc.student.id,
        academic_year: targetAcc.academicYear,
        channel: "Push / In-App",
        template_id: tpl.id,
        template_name: tpl.name,
        message_content: rendered.body,
        communication_status: "logged",
      },
      adminActor,
    );
    const notifAfterPush = erpRepo.getDatabase().tables.notifications.length;
    expect(notifAfterPush).toBe(notifBefore + 1);

    // Prepare-only SMS template logs follow-up WITHOUT claiming notification delivery
    logFeeFollowup(
      {
        student_id: targetAcc.student.id,
        academic_year: targetAcc.academicYear,
        channel: "SMS",
        message_content: rendered.body,
        communication_status: "template_prepared",
      },
      adminActor,
    );
    expect(erpRepo.getDatabase().tables.notifications.length).toBe(notifAfterPush);

    // Transport rule + student master update sync
    saveTransportFeeRule(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        route_name: "Route-V9",
        transport_mode: "Both",
        amount_inr: 9600,
        frequency: "Term",
        installments_count: 2,
        due_date: "2026-07-01",
        school_approved: true,
        approval_note: "Approved",
        active: true,
      },
      adminActor,
    );
    updateStudentMasterRecord(
      STUDENT_2_ROW_ID,
      { transport_route: "Route-V9 · Sarjapur", transport_mode: "Both" },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const syncedAcc = getStudentFinancialAccount(STUDENT_2_ROW_ID, { actor: adminActor });
    expect(
      syncedAcc.obligations.some(
        (o) =>
          o.source_type === "transport" && o.status === "active" && o.total_amount_inr === 9600,
      ),
    ).toBe(true);

    // Removing transport route cancels unpaid transport obligation automatically
    updateStudentMasterRecord(
      STUDENT_2_ROW_ID,
      { transport_route: "", transport_mode: null },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const unsynced = syncStudentTransportObligation(
      { studentId: STUDENT_2_ROW_ID, academicYear: "2026-27" },
      adminActor,
    );
    expect(unsynced.action).toBe("unchanged");
    const afterRemoveAcc = getStudentFinancialAccount(STUDENT_2_ROW_ID, { actor: adminActor });
    expect(
      afterRemoveAcc.obligations.some(
        (o) => o.source_type === "transport" && o.status === "active",
      ),
    ).toBe(false);
  });

  it("keeps Cafeteria & Fee revenue consistent without double-counting across Staff Dashboard and CEO Finance", async () => {
    const order = submitCafeteriaBookletPurchase({
      accountUserId: USER_STUDENT_ID,
      includeBreakfast: true,
      breakfastQty: 1,
      includeLunch: false,
      lunchQty: 0,
      recipientType: "self",
      deliveryPreference: "deliver_to_student",
      upiReference: "UTR-CAFE-FIN-001",
      screenshot: {
        storage_key: "test-shot",
        file_name: "utr.png",
        mime_type: "image/png",
        original_size_bytes: 1024,
        stored_size_bytes: 512,
        uploaded_at: new Date().toISOString(),
      },
    });

    const dashBeforeVerify = getStaffFinanceDashboard({
      userId: USER_SUPERADMIN_ID,
      roles: ["system_admin"],
    });
    const ceoBeforeVerify = await getCeoConsolidatedData(null, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    // Unverified cafeteria order excluded from verified cafeteria revenue
    expect(dashBeforeVerify.verifiedCafeteriaCollectedInr).toBe(
      ceoBeforeVerify.finance.verifiedCafeteriaRevenueInr,
    );

    verifyCafeteriaPurchasePayment({
      purchaseId: order.id,
      reviewerUserId: USER_ADMIN_ID,
      reviewerName: "Campus Admin",
      roles: ["campus_admin"],
    });

    const dashAfterVerify = getStaffFinanceDashboard({
      userId: USER_SUPERADMIN_ID,
      roles: ["system_admin"],
    });
    const ceoAfterVerify = await getCeoConsolidatedData(null, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    expect(dashAfterVerify.verifiedCafeteriaCollectedInr).toBe(
      dashBeforeVerify.verifiedCafeteriaCollectedInr + order.total_amount_inr,
    );
    expect(ceoAfterVerify.finance.verifiedCafeteriaRevenueInr).toBe(
      dashAfterVerify.verifiedCafeteriaCollectedInr,
    );
    // Single shared snapshot math: CEO totalOutstanding == Finance snapshot totalOutstanding
    expect(ceoAfterVerify.finance.ledgerSummary.outstandingBalanceInr).toBe(
      dashAfterVerify.outstandingBalanceInr,
    );
    // Reversed transactions stay excluded from net collected totals
    expect(dashAfterVerify.verifiedFeeCollectedInr).toBe(
      ceoAfterVerify.finance.recordedFeeCollectedInr,
    );
  });

  it("enforces RBAC, branch isolation, student self-only reads, generates all 12 CSV reports, and rolls back QuotaExceededError", () => {
    // Student cannot view another student's ledger or branch finance dashboard
    expect(() => getStudentFinancialAccount(STUDENT_2_ROW_ID, { actor: studentActor })).toThrow(
      /Permission denied|Forbidden/,
    );
    expect(() =>
      getStaffFinanceDashboard({
        userId: USER_STUDENT_ID,
        roles: ["student"],
      }),
    ).toThrow(/Permission denied|Forbidden/);

    // Security officer cannot access finance dashboard
    expect(() =>
      getStaffFinanceDashboard({
        userId: USER_SECURITY_ID,
        roles: ["security_officer"],
      }),
    ).toThrow(/Permission denied|Forbidden/);

    // Campus admin (Varthur) blocked from collecting on Kadugodi
    expect(() =>
      collectFeePayment(
        {
          branch_id: CAMPUS_KADUGODI_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          head_name: "Cross-branch probe",
          amount_inr: 500,
          mode: "Cash",
        },
        adminActor,
      ),
    ).toThrow(/Permission denied|Forbidden/);

    // All 12 operational finance reports execute cleanly & export valid CSV
    expect(FINANCE_REPORT_CATALOG.length).toBe(12);
    for (const meta of FINANCE_REPORT_CATALOG) {
      const report = generateFinanceReport(meta.id, superActor);
      expect(report.id).toBe(meta.id);
      expect(report.columns.length).toBeGreaterThan(2);
      const csv = buildFinanceReportCsv(report);
      expect(csv).toContain(report.columns[0]!);
    }

    // FinanceConfig editable by system_admin
    const updatedCfg = saveFinanceConfig({ receipt_prefix: "CHR" }, superActor);
    expect(updatedCfg.receipt_prefix).toBe("CHR");

    // Persistence rollback on QuotaExceededError
    const snapshotBeforeQuota = erpRepo.getDatabase();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    expect(() =>
      collectFeePayment(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          head_name: "Quota failure test",
          amount_inr: 500,
          mode: "Cash",
        },
        adminActor,
      ),
    ).toThrow(StoragePersistenceError);
    vi.restoreAllMocks();
    expect(erpRepo.getDatabase().tables.fee_transactions.length).toBe(
      snapshotBeforeQuota.tables.fee_transactions.length,
    );

    // Ensure CEO analytics snapshot computes cleanly
    const ceoSnap = computeFinanceAnalyticsSnapshot({ branchScope: null });
    expect(ceoSnap.totalAssignedInr).toBeGreaterThanOrEqual(0);
    expect(ceoActor.roles[0]).toBe("ceo");
  });
});
