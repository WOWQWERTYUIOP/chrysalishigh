import type { ErpDatabaseSchema } from "@/lib/storage/types";

export interface IntegrityIssue {
  id: string;
  severity: "error" | "warning";
  domain:
    | "students"
    | "users"
    | "finance"
    | "hrms"
    | "documents"
    | "admissions"
    | "cafeteria"
    | "audit"
    | "transport"
    | "examinations"
    | "parents";
  code: string;
  message: string;
  recordId?: string;
}

export interface IntegrityReport {
  checkedAt: string;
  schemaVersion: number;
  healthy: boolean;
  errorCount: number;
  warningCount: number;
  issues: IntegrityIssue[];
  counts: {
    campuses: number;
    users: number;
    students: number;
    classes: number;
    staffMembers: number;
    hrEmployees: number;
    feeTransactions: number;
    feeReceipts: number;
    auditLogs: number;
    plaintextPasswordUsers: number;
    transportVehicles: number;
    transportRoutes: number;
    transportAllocations: number;
    transportTrips: number;
    admissionApplications: number;
    admissionDocuments: number;
    admissionOffers: number;
    examinations: number;
    reportCardRecords: number;
    schoolDocuments: number;
    parentGuardians: number;
    parentChildLinks: number;
    parentLeaveRequests: number;
    parentMessageThreads: number;
  };
}

function findDuplicates<T>(items: T[], getKey: (item: T) => string | null | undefined): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const item of items) {
    const k = getKey(item)?.trim().toLowerCase();
    if (!k) continue;
    if (seen.has(k)) dupes.add(k);
    else seen.add(k);
  }
  return Array.from(dupes);
}

/**
 * Cross-module referential integrity, duplicate detection, and credential-hygiene validator.
 * Used before backup exports, during backup imports, and in the admin Data & Audit panel.
 */
export function validateDatabaseIntegrity(db: ErpDatabaseSchema): IntegrityReport {
  const issues: IntegrityIssue[] = [];
  const t = db.tables;

  const campusIds = new Set((t.campuses ?? []).map((c) => c.id));
  const classIds = new Set((t.classes ?? []).map((c) => c.id));
  const userIds = new Set((db.users ?? []).map((u) => u.id));
  const studentIds = new Set((t.students ?? []).map((s) => s.id));
  const txIds = new Set((t.fee_transactions ?? []).map((tx) => tx.id));
  const empIds = new Set((t.hr_employees ?? []).map((e) => e.id));

  // 1. Credential hygiene check — no plaintext passwords in users array
  const plaintextPasswordUsers = (db.users ?? []).filter(
    (u) => typeof u.password === "string" && u.password.length > 0,
  );
  if (plaintextPasswordUsers.length > 0) {
    issues.push({
      id: "users-plaintext-pw",
      severity: "error",
      domain: "users",
      code: "PLAINTEXT_PASSWORD_DETECTED",
      message: `${plaintextPasswordUsers.length} user record(s) still contain plaintext password fields.`,
    });
  }

  // 2. Duplicate checks
  for (const email of findDuplicates(db.users ?? [], (u) => u.email)) {
    issues.push({
      id: `dup-user-email-${email}`,
      severity: "error",
      domain: "users",
      code: "DUPLICATE_USER_EMAIL",
      message: `Duplicate user email detected: ${email}`,
    });
  }
  for (const adm of findDuplicates(t.students ?? [], (s) => s.admission_no)) {
    issues.push({
      id: `dup-student-adm-${adm}`,
      severity: "error",
      domain: "students",
      code: "DUPLICATE_ADMISSION_NO",
      message: `Duplicate student admission number detected: ${adm.toUpperCase()}`,
    });
  }
  for (const empNo of findDuplicates(t.hr_employees ?? [], (e) => e.employee_no)) {
    issues.push({
      id: `dup-emp-no-${empNo}`,
      severity: "warning",
      domain: "hrms",
      code: "DUPLICATE_EMPLOYEE_NO",
      message: `Duplicate HR employee number detected: ${empNo.toUpperCase()}`,
    });
  }
  for (const receiptNo of findDuplicates(t.fee_receipts ?? [], (r) => r.receipt_no)) {
    issues.push({
      id: `dup-receipt-${receiptNo}`,
      severity: "error",
      domain: "finance",
      code: "DUPLICATE_RECEIPT_NO",
      message: `Duplicate fee receipt number detected: ${receiptNo.toUpperCase()}`,
    });
  }

  // 3. Students ↔ Classes / Campuses / Users
  for (const st of t.students ?? []) {
    if (!classIds.has(st.class_id)) {
      issues.push({
        id: `orphan-student-class-${st.id}`,
        severity: "error",
        domain: "students",
        code: "ORPHAN_STUDENT_CLASS",
        message: `Student "${st.full_name}" references missing class ID ${st.class_id}.`,
        recordId: st.id,
      });
    }
    if (st.campus_id && !campusIds.has(st.campus_id)) {
      issues.push({
        id: `orphan-student-campus-${st.id}`,
        severity: "error",
        domain: "students",
        code: "ORPHAN_STUDENT_CAMPUS",
        message: `Student "${st.full_name}" references missing campus ID ${st.campus_id}.`,
        recordId: st.id,
      });
    }
    if (st.user_id && !userIds.has(st.user_id)) {
      issues.push({
        id: `orphan-student-user-${st.id}`,
        severity: "warning",
        domain: "students",
        code: "DANGLING_STUDENT_USER_LINK",
        message: `Student "${st.full_name}" links to missing auth user ID ${st.user_id}.`,
        recordId: st.id,
      });
    }
  }

  // 4. Finance ↔ Students / Transactions / Receipts
  for (const tx of t.fee_transactions ?? []) {
    if (!studentIds.has(tx.student_id)) {
      issues.push({
        id: `orphan-fee-tx-student-${tx.id}`,
        severity: "error",
        domain: "finance",
        code: "ORPHAN_FEE_TX_STUDENT",
        message: `Fee transaction ${tx.receipt_no} references missing student ${tx.student_id}.`,
        recordId: tx.id,
      });
    }
    if (!campusIds.has(tx.branch_id)) {
      issues.push({
        id: `orphan-fee-tx-branch-${tx.id}`,
        severity: "error",
        domain: "finance",
        code: "ORPHAN_FEE_TX_BRANCH",
        message: `Fee transaction ${tx.receipt_no} references missing branch ${tx.branch_id}.`,
        recordId: tx.id,
      });
    }
  }
  for (const rc of t.fee_receipts ?? []) {
    if (!txIds.has(rc.transaction_id)) {
      issues.push({
        id: `orphan-receipt-tx-${rc.id}`,
        severity: "warning",
        domain: "finance",
        code: "ORPHAN_RECEIPT_TRANSACTION",
        message: `Receipt ${rc.receipt_no} has no matching fee transaction ${rc.transaction_id}.`,
        recordId: rc.id,
      });
    }
  }

  // 5. HRMS ↔ Branches / Payroll
  for (const emp of t.hr_employees ?? []) {
    if (!campusIds.has(emp.branch_id)) {
      issues.push({
        id: `orphan-emp-branch-${emp.id}`,
        severity: "error",
        domain: "hrms",
        code: "ORPHAN_EMPLOYEE_BRANCH",
        message: `HR employee "${emp.full_name}" references missing branch ${emp.branch_id}.`,
        recordId: emp.id,
      });
    }
  }
  for (const item of t.hr_payroll_items ?? []) {
    if (!empIds.has(item.employee_id)) {
      issues.push({
        id: `orphan-payroll-emp-${item.id}`,
        severity: "error",
        domain: "hrms",
        code: "ORPHAN_PAYROLL_EMPLOYEE",
        message: `Payroll item references missing employee ${item.employee_id}.`,
        recordId: item.id,
      });
    }
  }

  // 6. User Roles ↔ Users / Branches
  for (const ur of t.user_roles ?? []) {
    if (!userIds.has(ur.user_id)) {
      issues.push({
        id: `orphan-role-user-${ur.id}`,
        severity: "warning",
        domain: "users",
        code: "ORPHAN_ROLE_ASSIGNMENT",
        message: `Role assignment (${ur.role}) points to missing user ${ur.user_id}.`,
        recordId: ur.id,
      });
    }
    if (ur.campus_id && !campusIds.has(ur.campus_id)) {
      issues.push({
        id: `orphan-role-campus-${ur.id}`,
        severity: "warning",
        domain: "users",
        code: "ORPHAN_ROLE_CAMPUS",
        message: `Role assignment (${ur.role}) references missing campus ${ur.campus_id}.`,
        recordId: ur.id,
      });
    }
  }

  // 7. Cafeteria proofs ↔ db.storage
  for (const purchase of t.cafeteria_booklet_purchases ?? []) {
    const key = purchase.screenshot?.storage_key;
    if (key && !db.storage?.[key]) {
      issues.push({
        id: `missing-cafe-proof-${purchase.id}`,
        severity: "warning",
        domain: "cafeteria",
        code: "MISSING_CAFETERIA_PROOF",
        message: `Cafeteria request ${purchase.request_code} references missing stored proof "${key}".`,
        recordId: purchase.id,
      });
    }
  }

  // 8. Check local audit hash chain integrity (newest-first storage)
  const logs = t.audit_logs ?? [];
  for (let i = 0; i < logs.length - 1; i++) {
    const newer = logs[i]!;
    const older = logs[i + 1]!;
    if (newer.prev_hash && older.entry_hash && newer.prev_hash !== older.entry_hash) {
      issues.push({
        id: `audit-chain-break-${newer.id}`,
        severity: "warning",
        domain: "audit",
        code: "AUDIT_HASH_CHAIN_GAP",
        message: `Audit chain hash gap detected at entry ${newer.id} (${newer.action}).`,
        recordId: newer.id,
      });
      break;
    }
  }

  // 9. Transport referential integrity & capacity checks
  const vehicleMap = new Map((t.transport_vehicles ?? []).map((v) => [v.id, v]));
  const routeMap = new Map((t.transport_routes ?? []).map((r) => [r.id, r]));
  const activeAllocByRoute = new Map<string, number>();

  for (const v of t.transport_vehicles ?? []) {
    if (!campusIds.has(v.campus_id)) {
      issues.push({
        id: `orphan-veh-campus-${v.id}`,
        severity: "error",
        domain: "transport",
        code: "ORPHAN_VEHICLE_CAMPUS",
        message: `Vehicle ${v.registration_no} references missing campus ${v.campus_id}.`,
        recordId: v.id,
      });
    }
  }
  for (const r of t.transport_routes ?? []) {
    if (!campusIds.has(r.branch_id)) {
      issues.push({
        id: `orphan-route-campus-${r.id}`,
        severity: "error",
        domain: "transport",
        code: "ORPHAN_ROUTE_CAMPUS",
        message: `Transport route ${r.route_code} references missing campus ${r.branch_id}.`,
        recordId: r.id,
      });
    }
    if (r.vehicle_id && !vehicleMap.has(r.vehicle_id)) {
      issues.push({
        id: `orphan-route-veh-${r.id}`,
        severity: "warning",
        domain: "transport",
        code: "DANGLING_ROUTE_VEHICLE",
        message: `Route ${r.route_code} references missing vehicle ${r.vehicle_id}.`,
        recordId: r.id,
      });
    }
  }
  for (const c of t.transport_crew_assignments ?? []) {
    if (!empIds.has(c.employee_id)) {
      issues.push({
        id: `orphan-crew-emp-${c.id}`,
        severity: "error",
        domain: "transport",
        code: "ORPHAN_CREW_HR_EMPLOYEE",
        message: `Transport crew assignment references missing HRMS employee ${c.employee_id}.`,
        recordId: c.id,
      });
    }
  }
  for (const a of t.transport_student_allocations ?? []) {
    if (!studentIds.has(a.student_id)) {
      issues.push({
        id: `orphan-alloc-student-${a.id}`,
        severity: "error",
        domain: "transport",
        code: "ORPHAN_ALLOCATION_STUDENT",
        message: `Transport allocation references missing student ${a.student_id}.`,
        recordId: a.id,
      });
    }
    if (!routeMap.has(a.route_id)) {
      issues.push({
        id: `orphan-alloc-route-${a.id}`,
        severity: "error",
        domain: "transport",
        code: "ORPHAN_ALLOCATION_ROUTE",
        message: `Transport allocation references missing route ${a.route_id}.`,
        recordId: a.id,
      });
    }
    if (a.status === "active") {
      activeAllocByRoute.set(a.route_id, (activeAllocByRoute.get(a.route_id) ?? 0) + 1);
    }
  }
  for (const [routeId, count] of activeAllocByRoute.entries()) {
    const route = routeMap.get(routeId);
    if (!route) continue;
    const veh = route.vehicle_id ? vehicleMap.get(route.vehicle_id) : undefined;
    const cap = route.capacity_override ?? veh?.seating_capacity ?? null;
    if (cap !== null && count > cap) {
      issues.push({
        id: `route-overcapacity-${routeId}`,
        severity: "warning",
        domain: "transport",
        code: "ROUTE_OVERCAPACITY",
        message: `Route ${route.route_code} has ${count} active allocations exceeding capacity ${cap}.`,
        recordId: routeId,
      });
    }
  }

  // 8. Admissions Management checks (Schema v10)
  const appIds = new Set((t.admission_applications ?? []).map((a) => a.id));
  for (const appNo of findDuplicates(t.admission_applications ?? [], (a) => a.application_no)) {
    issues.push({
      id: `dup-app-no-${appNo}`,
      severity: "error",
      domain: "admissions",
      code: "DUPLICATE_APPLICATION_NO",
      message: `Duplicate admission application number detected: ${appNo.toUpperCase()}`,
    });
  }
  for (const offNo of findDuplicates(t.admission_offers ?? [], (o) => o.offer_no)) {
    issues.push({
      id: `dup-offer-no-${offNo}`,
      severity: "error",
      domain: "admissions",
      code: "DUPLICATE_OFFER_NO",
      message: `Duplicate admission offer number detected: ${offNo.toUpperCase()}`,
    });
  }
  for (const app of t.admission_applications ?? []) {
    if (!campusIds.has(app.branch_id)) {
      issues.push({
        id: `orphan-app-campus-${app.id}`,
        severity: "error",
        domain: "admissions",
        code: "ORPHAN_APPLICATION_CAMPUS",
        message: `Application ${app.application_no} references missing campus ${app.branch_id}.`,
        recordId: app.id,
      });
    }
    if (app.converted_student_id && !studentIds.has(app.converted_student_id)) {
      issues.push({
        id: `orphan-app-student-${app.id}`,
        severity: "error",
        domain: "admissions",
        code: "ORPHAN_CONVERTED_STUDENT",
        message: `Application ${app.application_no} links to missing converted student ${app.converted_student_id}.`,
        recordId: app.id,
      });
    }
  }
  for (const doc of t.admission_documents ?? []) {
    if (!appIds.has(doc.application_id)) {
      issues.push({
        id: `orphan-admdoc-app-${doc.id}`,
        severity: "error",
        domain: "admissions",
        code: "ORPHAN_ADMISSION_DOCUMENT",
        message: `Admission document references missing application ${doc.application_id}.`,
        recordId: doc.id,
      });
    }
  }
  for (const asmt of t.admission_assessments ?? []) {
    if (!appIds.has(asmt.application_id)) {
      issues.push({
        id: `orphan-admasmt-app-${asmt.id}`,
        severity: "error",
        domain: "admissions",
        code: "ORPHAN_ADMISSION_ASSESSMENT",
        message: `Admission assessment references missing application ${asmt.application_id}.`,
        recordId: asmt.id,
      });
    }
  }
  for (const off of t.admission_offers ?? []) {
    if (!appIds.has(off.application_id)) {
      issues.push({
        id: `orphan-admoffer-app-${off.id}`,
        severity: "error",
        domain: "admissions",
        code: "ORPHAN_ADMISSION_OFFER",
        message: `Admission offer references missing application ${off.application_id}.`,
        recordId: off.id,
      });
    }
  }

  // 9. Examinations, Report Cards & School Documents (Schema v11)
  const examMap = new Map((t.examinations ?? []).map((e) => [e.id, e]));
  const examSubjectMap = new Map((t.exam_subjects ?? []).map((s) => [s.id, s]));

  for (const exam of t.examinations ?? []) {
    if (!campusIds.has(exam.branch_id)) {
      issues.push({
        id: `orphan-exam-campus-${exam.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_EXAM_CAMPUS",
        message: `Examination ${exam.name} (${exam.exam_code}) references missing campus ${exam.branch_id}.`,
        recordId: exam.id,
      });
    }
  }
  for (const subj of t.exam_subjects ?? []) {
    if (!examMap.has(subj.exam_id)) {
      issues.push({
        id: `orphan-examsubj-exam-${subj.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_EXAM_SUBJECT_EXAM",
        message: `Exam subject ${subj.subject} references missing examination ${subj.exam_id}.`,
        recordId: subj.id,
      });
    }
    if (!classIds.has(subj.class_id)) {
      issues.push({
        id: `orphan-examsubj-class-${subj.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_EXAM_SUBJECT_CLASS",
        message: `Exam subject ${subj.subject} references missing class ${subj.class_id}.`,
        recordId: subj.id,
      });
    }
  }
  for (const mark of t.exam_student_marks ?? []) {
    if (!examSubjectMap.has(mark.exam_subject_id)) {
      issues.push({
        id: `orphan-mark-subj-${mark.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_MARK_EXAM_SUBJECT",
        message: `Student mark record references missing exam subject ${mark.exam_subject_id}.`,
        recordId: mark.id,
      });
    }
    if (!studentIds.has(mark.student_id)) {
      issues.push({
        id: `orphan-mark-student-${mark.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_MARK_STUDENT",
        message: `Student mark record references missing student ${mark.student_id}.`,
        recordId: mark.id,
      });
    }
  }
  for (const rc of t.report_card_records ?? []) {
    if (!studentIds.has(rc.student_id)) {
      issues.push({
        id: `orphan-rc-student-${rc.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_REPORT_CARD_STUDENT",
        message: `Report card ${rc.report_no} references missing student ${rc.student_id}.`,
        recordId: rc.id,
      });
    }
    if (!examMap.has(rc.exam_id)) {
      issues.push({
        id: `orphan-rc-exam-${rc.id}`,
        severity: "error",
        domain: "examinations",
        code: "ORPHAN_REPORT_CARD_EXAM",
        message: `Report card ${rc.report_no} references missing examination ${rc.exam_id}.`,
        recordId: rc.id,
      });
    }
  }
  for (const slug of findDuplicates(t.school_documents ?? [], (d) => d.slug)) {
    issues.push({
      id: `dup-doc-slug-${slug}`,
      severity: "error",
      domain: "documents",
      code: "DUPLICATE_SCHOOL_DOCUMENT_SLUG",
      message: `Duplicate school document slug detected: ${slug}`,
    });
  }

  // 10. Parent Portal & Communication checks (Schema v12)
  const guardianIds = new Set((t.parent_guardians ?? []).map((g) => g.id));
  const activePairSeen = new Set<string>();
  const threadIds = new Set((t.parent_message_threads ?? []).map((th) => th.id));

  for (const g of t.parent_guardians ?? []) {
    if (g.user_id && !userIds.has(g.user_id)) {
      issues.push({
        id: `orphan-guardian-user-${g.id}`,
        severity: "warning",
        domain: "parents",
        code: "DANGLING_GUARDIAN_USER_LINK",
        message: `Guardian "${g.full_name}" references missing auth user ${g.user_id}.`,
        recordId: g.id,
      });
    }
    if (g.preferred_campus_id && !campusIds.has(g.preferred_campus_id)) {
      issues.push({
        id: `orphan-guardian-campus-${g.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_GUARDIAN_BRANCH",
        message: `Guardian "${g.full_name}" references missing campus ${g.preferred_campus_id}.`,
        recordId: g.id,
      });
    }
  }

  for (const link of t.parent_child_links ?? []) {
    if (!guardianIds.has(link.parent_id)) {
      issues.push({
        id: `orphan-link-guardian-${link.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_LINK_GUARDIAN",
        message: `Parent-child link ${link.id} references missing guardian ${link.parent_id}.`,
        recordId: link.id,
      });
    }
    if (!studentIds.has(link.student_id)) {
      issues.push({
        id: `orphan-link-student-${link.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_LINK_STUDENT",
        message: `Parent-child link ${link.id} references missing student ${link.student_id}.`,
        recordId: link.id,
      });
    }
    if (link.status === "active") {
      const pairKey = `${link.parent_id}::${link.student_id}`;
      if (activePairSeen.has(pairKey)) {
        issues.push({
          id: `dup-active-parent-link-${link.id}`,
          severity: "warning",
          domain: "parents",
          code: "DUPLICATE_ACTIVE_PARENT_CHILD_LINK",
          message: `Duplicate active link between guardian ${link.parent_id} and student ${link.student_id}.`,
          recordId: link.id,
        });
      }
      activePairSeen.add(pairKey);
    }
  }

  for (const lr of t.parent_leave_requests ?? []) {
    if (!studentIds.has(lr.student_id)) {
      issues.push({
        id: `orphan-leave-student-${lr.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_LEAVE_STUDENT",
        message: `Parent leave request ${lr.request_code} references missing student ${lr.student_id}.`,
        recordId: lr.id,
      });
    }
    if (!guardianIds.has(lr.parent_id)) {
      issues.push({
        id: `orphan-leave-guardian-${lr.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_LEAVE_GUARDIAN",
        message: `Parent leave request ${lr.request_code} references missing guardian ${lr.parent_id}.`,
        recordId: lr.id,
      });
    }
  }

  for (const th of t.parent_message_threads ?? []) {
    if (!studentIds.has(th.student_id)) {
      issues.push({
        id: `orphan-thread-student-${th.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_THREAD_STUDENT",
        message: `Parent message thread ${th.thread_code} references missing student ${th.student_id}.`,
        recordId: th.id,
      });
    }
    if (!guardianIds.has(th.parent_id)) {
      issues.push({
        id: `orphan-thread-guardian-${th.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_THREAD_GUARDIAN",
        message: `Parent message thread ${th.thread_code} references missing guardian ${th.parent_id}.`,
        recordId: th.id,
      });
    }
  }

  for (const entry of t.parent_message_entries ?? []) {
    if (!threadIds.has(entry.thread_id)) {
      issues.push({
        id: `orphan-msg-entry-${entry.id}`,
        severity: "error",
        domain: "parents",
        code: "ORPHAN_MESSAGE_THREAD_ENTRY",
        message: `Message entry ${entry.id} references missing thread ${entry.thread_id}.`,
        recordId: entry.id,
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;

  return {
    checkedAt: new Date().toISOString(),
    schemaVersion: db.schemaVersion,
    healthy: errorCount === 0,
    errorCount,
    warningCount,
    issues,
    counts: {
      campuses: (t.campuses ?? []).length,
      users: (db.users ?? []).length,
      students: (t.students ?? []).length,
      classes: (t.classes ?? []).length,
      staffMembers: (t.staff_members ?? []).length,
      hrEmployees: (t.hr_employees ?? []).length,
      feeTransactions: (t.fee_transactions ?? []).length,
      feeReceipts: (t.fee_receipts ?? []).length,
      auditLogs: logs.length,
      plaintextPasswordUsers: plaintextPasswordUsers.length,
      transportVehicles: (t.transport_vehicles ?? []).length,
      transportRoutes: (t.transport_routes ?? []).length,
      transportAllocations: (t.transport_student_allocations ?? []).length,
      transportTrips: (t.transport_trips ?? []).length,
      admissionApplications: (t.admission_applications ?? []).length,
      admissionDocuments: (t.admission_documents ?? []).length,
      admissionOffers: (t.admission_offers ?? []).length,
      examinations: (t.examinations ?? []).length,
      reportCardRecords: (t.report_card_records ?? []).length,
      schoolDocuments: (t.school_documents ?? []).length,
      parentGuardians: (t.parent_guardians ?? []).length,
      parentChildLinks: (t.parent_child_links ?? []).length,
      parentLeaveRequests: (t.parent_leave_requests ?? []).length,
      parentMessageThreads: (t.parent_message_threads ?? []).length,
    },
  };
}
