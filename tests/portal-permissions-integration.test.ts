import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { staffNav, isNavItemAuthorized } from "@/components/portal/nav-config";
import { evaluateRouteAccess } from "@/lib/route-guards";
import {
  convertEnquiryToStudent,
  listEnquiriesFiltered,
  saveEnquiryRecord,
} from "@/lib/admissions-api";
import {
  listCalendarEventsFiltered,
  listScopedClassesWithStats,
  markClassAttendanceBatch,
  saveCalendarEvent,
} from "@/lib/staff-teacher-api";
import { clearPersistenceStateForTests } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_KADUGODI_X_A_ID,
  DEMO_CLASS_ID,
  USER_ADMIN_ID,
  USER_STUDENT_ID,
  USER_TEACHER_ID,
} from "@/lib/storage/seed";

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

describe("RBAC, Branch Isolation & Cross-Portal Reactive Consistency", () => {
  it("enforces branch boundaries for enquiry reads/writes and calendar mutations", () => {
    expect(() =>
      saveEnquiryRecord(
        {
          branch_id: CAMPUS_KADUGODI_ID,
          academic_year: "2026-27",
          enquiry_date: "2026-06-12",
          student_name: "Cross Branch Student",
          parent_name: "Parent",
          parent_phone: "9988776655",
          applying_grade: "Grade 9",
          source: "Walk-in",
          status: "Enquiry Received",
        },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).toThrow(/cross-branch/i);

    const adminEnquiries = listEnquiriesFiltered({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_KADUGODI_ID,
    });
    expect(adminEnquiries).toHaveLength(0);

    expect(() =>
      saveCalendarEvent(
        {
          branch_id: CAMPUS_KADUGODI_ID,
          title: "Unauthorized Branch Event",
          start_date: "2026-06-15",
          end_date: "2026-06-15",
          event_type: "Event",
          audience: "All",
          organizer: "Admin",
        },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).toThrow(/cross-branch/i);
  });

  it("blocks unassigned teachers from marking attendance on unassigned classes", () => {
    const teacherClasses = listScopedClassesWithStats({
      userId: USER_TEACHER_ID,
      roles: ["teacher"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(teacherClasses.some((c) => c.id === DEMO_CLASS_ID)).toBe(true);

    expect(() =>
      markClassAttendanceBatch({
        userId: USER_TEACHER_ID,
        roles: ["teacher"],
        classId: CLASS_KADUGODI_X_A_ID,
        date: "2026-06-15",
        entries: [{ studentId: "fake-student", status: "present" }],
      }),
    ).toThrow();
  });

  it("includes /staff-portal/calendar in staffNav and guards staff calendar against unauthorized roles", () => {
    const calItem = staffNav.find((i) => i.to === "/staff-portal/calendar");
    expect(calItem).toBeDefined();
    expect(isNavItemAuthorized(calItem!, ["campus_admin"])).toBe(true);

    const deniedStudent = evaluateRouteAccess({
      userId: USER_STUDENT_ID,
      roles: ["student"],
      allowedRoles: ["campus_admin", "system_admin"],
      requiredPermission: "view_dashboard",
      unauthenticatedRedirectTo: "/staff",
      unauthorizedPermissionRedirectTo: "/staff-portal",
    });
    expect(deniedStudent.allowed).toBe(false);

    const allowedStaff = evaluateRouteAccess({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      allowedRoles: ["campus_admin", "system_admin"],
      requiredPermission: "view_dashboard",
      unauthenticatedRedirectTo: "/staff",
      unauthorizedPermissionRedirectTo: "/staff-portal",
    });
    expect(allowedStaff.allowed).toBe(true);
  });

  it("propagates enquiry-to-student conversions and published calendar events across portals immediately", () => {
    const beforeClasses = listScopedClassesWithStats({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    const beforeDemoCount = beforeClasses.find((c) => c.id === DEMO_CLASS_ID)?.studentCount ?? 0;

    const enq = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        enquiry_date: "2026-06-12",
        student_name: "Cross Portal Scholar",
        parent_name: "Parent Scholar",
        parent_phone: "9112233445",
        applying_grade: "Grade 10",
        source: "Walk-in",
        status: "Selected",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    convertEnquiryToStudent(
      { enquiryId: enq.id, classId: DEMO_CLASS_ID },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const afterClasses = listScopedClassesWithStats({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    const afterDemoCount = afterClasses.find((c) => c.id === DEMO_CLASS_ID)?.studentCount ?? 0;
    expect(afterDemoCount).toBe(beforeDemoCount + 1);

    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Annual Founders Assembly",
        start_date: "2099-01-15",
        end_date: "2099-01-15",
        event_type: "Assembly",
        audience: "All Students",
        organizer: "Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const studentEvents = listCalendarEventsFiltered({
      userId: USER_STUDENT_ID,
      branchId: CAMPUS_VARTHUR_ID,
      window: "upcoming",
      includeDrafts: false,
    });
    expect(studentEvents.some((e) => e.title === "Annual Founders Assembly")).toBe(true);
  });
});
