import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarWorkspace, type CalendarPortalBase } from "@/components/portal/calendar-workspace";
import {
  ceoNav,
  hrNav,
  securityNav,
  staffNav,
  studentNav,
  teacherNav,
} from "@/components/portal/nav-config";
import { BranchScopeProvider } from "@/lib/portal-scope";
import {
  deleteCalendarEvent,
  listCalendarEvents,
  resolveNotificationRouteForRoles,
  saveCalendarEvent,
} from "@/lib/staff-teacher-api";
import { clearPersistenceStateForTests, erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_IX_B_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_HR_BRANCH_ID,
  USER_HR_ORG_ID,
  USER_SECURITY_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
} from "@/lib/storage/seed";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

async function flushRender() {
  await new Promise((r) => setTimeout(r, 15));
  await act(async () => {
    await Promise.resolve();
  });
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
}

const activeRoots: Array<{ root: Root; container: HTMLElement; qc: QueryClient }> = [];

async function mountCalendar(opts: {
  portalBase: CalendarPortalBase;
  email: string;
  password: string;
  withBranchScope?: boolean;
}) {
  const session = await erpRepo.signInWithPassword(opts.email, opts.password);
  expect(session.user.id).toBeTruthy();

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const qc = makeQueryClient();
  const branches = erpRepo.getAccessibleBranches(session.user.id);

  const tree = (
    <QueryClientProvider client={qc}>
      {opts.withBranchScope ? (
        <BranchScopeProvider branches={branches} canSwitchAll={branches.length > 1}>
          <CalendarWorkspace portalBase={opts.portalBase} />
        </BranchScopeProvider>
      ) : (
        <CalendarWorkspace portalBase={opts.portalBase} />
      )}
    </QueryClientProvider>
  );

  await act(async () => {
    root.render(tree);
  });
  await flushRender();

  const handle = {
    container,
    qc,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      qc.clear();
    },
  };
  activeRoots.push({ root, container, qc });
  return handle;
}

async function navigateToYearMonth(
  container: HTMLElement,
  targetYear: number,
  targetMonthOneBased: number,
) {
  const yearSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Select year"]');
  expect(yearSelect).not.toBeNull();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    setter?.call(yearSelect, String(targetYear));
    yearSelect!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flushRender();

  const now = new Date();
  const currentMonthOneBased = now.getMonth() + 1;
  const diff = targetMonthOneBased - currentMonthOneBased;
  if (diff !== 0) {
    const label = diff > 0 ? "Next month" : "Previous month";
    const btn = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    expect(btn).not.toBeNull();
    for (let i = 0; i < Math.abs(diff); i++) {
      await act(async () => {
        btn!.click();
      });
    }
    await flushRender();
  }
}

beforeEach(() => {
  window.localStorage.clear();
  clearPersistenceStateForTests();
  vi.restoreAllMocks();
});

afterEach(async () => {
  while (activeRoots.length > 0) {
    const entry = activeRoots.pop()!;
    await act(async () => {
      entry.root.unmount();
    });
    entry.container.remove();
    entry.qc.clear();
  }
  document.body.innerHTML = "";
  window.localStorage.clear();
  clearPersistenceStateForTests();
  vi.restoreAllMocks();
});

describe("Unified Calendar Standard Across All Portals", () => {
  it("exposes unified calendar navigation routes and notification routing across all portals", () => {
    expect(studentNav.some((i) => i.to === "/calendar")).toBe(true);
    expect(teacherNav.some((i) => i.to === "/teacher-portal/calendar")).toBe(true);
    expect(staffNav.some((i) => i.to === "/staff-portal/calendar")).toBe(true);
    expect(hrNav.some((i) => i.to === "/hr-portal/calendar")).toBe(true);
    expect(ceoNav.some((i) => i.to === "/ceo-portal/calendar")).toBe(true);
    expect(securityNav.some((i) => i.to === "/security-portal/calendar")).toBe(true);

    expect(resolveNotificationRouteForRoles("/calendar", ["student"])).toBe("/calendar");
    expect(resolveNotificationRouteForRoles("/calendar", ["parent"])).toBe("/calendar");
    expect(resolveNotificationRouteForRoles("/calendar", ["teacher"])).toBe(
      "/teacher-portal/calendar",
    );
    expect(resolveNotificationRouteForRoles("/calendar", ["campus_admin"])).toBe(
      "/staff-portal/calendar",
    );
    expect(resolveNotificationRouteForRoles("/calendar", ["system_admin"])).toBe(
      "/staff-portal/calendar",
    );
    expect(resolveNotificationRouteForRoles("/calendar", ["ceo"])).toBe("/ceo-portal/calendar");
    expect(resolveNotificationRouteForRoles("/calendar", ["hr_admin"])).toBe("/hr-portal/calendar");
    expect(resolveNotificationRouteForRoles("/calendar", ["security_staff"])).toBe(
      "/security-portal/calendar",
    );
  });

  it("renders the identical Teacher Portal grid with event/holiday names directly inside date cells across every portal", async () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    saveCalendarEvent(
      {
        branch_id: null,
        title: "Republic Holiday Marker",
        start_date: todayIso,
        end_date: todayIso,
        event_type: "National Holiday",
        audience: "All Branches",
        organizer: "System Administrator",
        status: "published",
      },
      { userId: USER_SUPERADMIN_ID },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Founders Day Showcase",
        start_date: todayIso,
        end_date: todayIso,
        event_type: "Event",
        audience: "All Campus Classes",
        organizer: "Demo Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID },
    );

    const portals: Array<{
      portalBase: CalendarPortalBase;
      email: string;
      password: string;
      withBranchScope?: boolean;
    }> = [
      {
        portalBase: "teacher",
        email: "teacher.varthur@demo.chrysalisconnect.in",
        password: "Teacher@123",
      },
      {
        portalBase: "staff",
        email: "admin.varthur@demo.chrysalisconnect.in",
        password: "Admin@123",
      },
      {
        portalBase: "staff",
        email: "superadmin@demo.chrysalisconnect.in",
        password: "SuperAdmin@123",
      },
      {
        portalBase: "student",
        email: "student.varthur@demo.chrysalisconnect.in",
        password: "Student@123",
      },
      {
        portalBase: "ceo",
        email: "ceo@demo.chrysalisconnect.in",
        password: "Ceo@123",
        withBranchScope: true,
      },
      {
        portalBase: "hr",
        email: "hr@demo.chrysalisconnect.in",
        password: "HrAdmin@123",
        withBranchScope: true,
      },
      {
        portalBase: "security",
        email: "security.varthur@demo.chrysalisconnect.in",
        password: "Security@123",
        withBranchScope: true,
      },
    ];

    for (const p of portals) {
      const mounted = await mountCalendar(p);
      try {
        expect(mounted.container.textContent).toContain("Calendar, Events & Holidays");
        expect(mounted.container.textContent).toContain("Sun");
        expect(mounted.container.textContent).toContain("Sat");

        const todayCell = mounted.container.querySelector(`[data-calendar-date="${todayIso}"]`);
        expect(todayCell).not.toBeNull();
        expect(todayCell!.textContent).toContain("Republic Holiday Marker");
        expect(todayCell!.textContent).toContain("Founders Day Showcase");
        expect(todayCell!.innerHTML).toContain("bg-rose-600");
        expect(todayCell!.innerHTML).toContain("bg-[color:var(--signal)]");
      } finally {
        await mounted.unmount();
      }
    }
  });

  it("supports month & year navigation, multi-event overflow (+N more), day selection, and event detail inspection", async () => {
    const targetIso = "2027-02-12";
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Morning Sports Heats",
        start_date: targetIso,
        end_date: targetIso,
        start_time: "08:30",
        end_time: "11:00",
        event_type: "Activity",
        audience: "All Campus Classes",
        organizer: "Demo Campus Admin",
        location: "Main Ground",
        description: "Track & field qualifiers for Grades VI–X.",
        instructions: "Wear house uniform.",
        status: "published",
      },
      { userId: USER_ADMIN_ID },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Mid-Term Science Exam",
        start_date: targetIso,
        end_date: targetIso,
        event_type: "Exam",
        audience: "Grades VIII–X",
        organizer: "Exam Cell",
        status: "published",
      },
      { userId: USER_ADMIN_ID },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Grade X PTM Briefing",
        start_date: targetIso,
        end_date: targetIso,
        event_type: "PTM",
        audience: "Parents & Teachers",
        organizer: "Principal",
        is_ptm: true,
        status: "published",
      },
      { userId: USER_ADMIN_ID },
    );

    const mounted = await mountCalendar({
      portalBase: "student",
      email: "student.varthur@demo.chrysalisconnect.in",
      password: "Student@123",
    });

    try {
      // Navigate via year selector + month buttons to January 2027 (seeded Makar Sankranti & Republic Day)
      await navigateToYearMonth(mounted.container, 2027, 1);
      const sankrantiCell = mounted.container.querySelector('[data-calendar-date="2027-01-15"]');
      const republicCell = mounted.container.querySelector('[data-calendar-date="2027-01-26"]');
      expect(sankrantiCell?.textContent).toContain("Makar Sankranti");
      expect(republicCell?.textContent).toContain("Republic Day Celebration");

      // Step forward one month to February 2027
      const nextBtn = mounted.container.querySelector<HTMLButtonElement>(
        'button[aria-label="Next month"]',
      );
      await act(async () => {
        nextBtn?.click();
      });
      await flushRender();

      const dayBtn = mounted.container.querySelector<HTMLButtonElement>(
        `[data-calendar-date="${targetIso}"]`,
      );
      expect(dayBtn).not.toBeNull();
      expect(dayBtn!.textContent).toContain("+1 more");

      // Clicking the day selects it and displays all 3 events in Schedule List
      await act(async () => {
        dayBtn!.click();
      });
      await flushRender();

      expect(mounted.container.textContent).toContain(`Events on ${targetIso}`);
      expect(mounted.container.textContent).toContain("Morning Sports Heats");
      expect(mounted.container.textContent).toContain("Mid-Term Science Exam");
      expect(mounted.container.textContent).toContain("Grade X PTM Briefing");

      // Clicking the event title opens the Event Details dialog
      const detailTrigger = Array.from(mounted.container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Morning Sports Heats",
      );
      expect(detailTrigger).toBeDefined();
      await act(async () => {
        detailTrigger!.click();
      });
      await flushRender();

      const dialog = mounted.container.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();
      expect(dialog!.textContent).toContain("Track & field qualifiers for Grades VI–X.");
      expect(dialog!.textContent).toContain("Wear house uniform.");
      expect(dialog!.textContent).toContain("Main Ground");
    } finally {
      await mounted.unmount();
    }
  });

  it("synchronizes creates, edits, and deletes across portals immediately via erpRepo", async () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const teacherView = await mountCalendar({
      portalBase: "teacher",
      email: "teacher.varthur@demo.chrysalisconnect.in",
      password: "Teacher@123",
    });
    const ceoView = await mountCalendar({
      portalBase: "ceo",
      email: "ceo@demo.chrysalisconnect.in",
      password: "Ceo@123",
      withBranchScope: true,
    });

    try {
      const created = saveCalendarEvent(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          title: "Annual Founders Assembly",
          start_date: todayIso,
          end_date: todayIso,
          event_type: "Assembly",
          audience: "All Students & Staff",
          organizer: "System Administrator",
          status: "published",
        },
        { userId: USER_SUPERADMIN_ID },
      );
      await flushRender();

      expect(teacherView.container.textContent).toContain("Annual Founders Assembly");
      expect(ceoView.container.textContent).toContain("Annual Founders Assembly");

      saveCalendarEvent(
        {
          id: created.id,
          branch_id: CAMPUS_VARTHUR_ID,
          title: "Annual Founders Gala",
          start_date: todayIso,
          end_date: todayIso,
          event_type: "Event",
          audience: "All Students & Staff",
          organizer: "System Administrator",
          status: "published",
        },
        { userId: USER_SUPERADMIN_ID },
      );
      await flushRender();

      expect(teacherView.container.textContent).toContain("Annual Founders Gala");
      expect(ceoView.container.textContent).toContain("Annual Founders Gala");

      deleteCalendarEvent(created.id, { userId: USER_SUPERADMIN_ID });
      await flushRender();

      expect(teacherView.container.textContent).not.toContain("Annual Founders Gala");
      expect(ceoView.container.textContent).not.toContain("Annual Founders Gala");
    } finally {
      await teacherView.unmount();
      await ceoView.unmount();
    }
  });

  it("enforces strict role & branch visibility: hides drafts, staff-only, other-branch, and other-class events from students and strips write UI from read-only roles", async () => {
    const todayIso = new Date().toISOString().slice(0, 10);

    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Draft Campus Audit",
        start_date: todayIso,
        end_date: todayIso,
        event_type: "Event",
        audience: "All Campus Classes",
        organizer: "Admin",
        status: "draft",
      },
      { userId: USER_ADMIN_ID },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Faculty Appraisal Review",
        start_date: todayIso,
        end_date: todayIso,
        event_type: "Event",
        audience: "Staff Only",
        organizer: "HR Admin",
        status: "published",
      },
      { userId: USER_HR_ORG_ID },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_KADUGODI_ID,
        title: "Kadugodi Founders Run",
        start_date: todayIso,
        end_date: todayIso,
        event_type: "Activity",
        audience: "All Campus Classes",
        organizer: "CEO",
        status: "published",
      },
      { userId: USER_CEO_ID },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Grade IX-B Lab Orientation",
        start_date: todayIso,
        end_date: todayIso,
        event_type: "Activity",
        audience: "Grade IX-B",
        class_ids: [CLASS_IX_B_ID],
        organizer: "Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID },
    );

    const studentEvents = listCalendarEvents({ userId: USER_STUDENT_ID });
    const studentTitles = studentEvents.map((e) => e.title);
    expect(studentTitles).not.toContain("Draft Campus Audit");
    expect(studentTitles).not.toContain("Faculty Appraisal Review");
    expect(studentTitles).not.toContain("Kadugodi Founders Run");
    expect(studentTitles).not.toContain("Grade IX-B Lab Orientation");

    const hrBranchEvents = listCalendarEvents({ userId: USER_HR_BRANCH_ID });
    expect(hrBranchEvents.map((e) => e.title)).not.toContain("Kadugodi Founders Run");
    expect(hrBranchEvents.map((e) => e.title)).toContain("Faculty Appraisal Review");

    const secEvents = listCalendarEvents({ userId: USER_SECURITY_ID });
    expect(secEvents.map((e) => e.title)).not.toContain("Kadugodi Founders Run");
    expect(secEvents.map((e) => e.title)).not.toContain("Draft Campus Audit");

    const studentMounted = await mountCalendar({
      portalBase: "student",
      email: "student.varthur@demo.chrysalisconnect.in",
      password: "Student@123",
    });
    try {
      expect(studentMounted.container.textContent).not.toContain("+ Event / Holiday");
      expect(studentMounted.container.textContent).not.toContain("+ Post PTM");
      expect(studentMounted.container.textContent).not.toContain("Draft Campus Audit");
      expect(studentMounted.container.textContent).not.toContain("Faculty Appraisal Review");
      expect(studentMounted.container.textContent).not.toContain("Kadugodi Founders Run");
      expect(studentMounted.container.querySelector('button[aria-label^="Edit "]')).toBeNull();
      expect(studentMounted.container.querySelector('button[aria-label^="Delete "]')).toBeNull();
    } finally {
      await studentMounted.unmount();
    }

    const securityMounted = await mountCalendar({
      portalBase: "security",
      email: "security.varthur@demo.chrysalisconnect.in",
      password: "Security@123",
      withBranchScope: true,
    });
    try {
      expect(securityMounted.container.textContent).not.toContain("+ Event / Holiday");
      expect(securityMounted.container.textContent).not.toContain("+ Post PTM");
      expect(securityMounted.container.querySelector('button[aria-label^="Edit "]')).toBeNull();
    } finally {
      await securityMounted.unmount();
    }

    const adminMounted = await mountCalendar({
      portalBase: "staff",
      email: "admin.varthur@demo.chrysalisconnect.in",
      password: "Admin@123",
    });
    try {
      expect(adminMounted.container.textContent).toContain("+ Event / Holiday");
      expect(adminMounted.container.textContent).toContain("+ Post PTM");
      expect(adminMounted.container.textContent).toContain("Draft Campus Audit");
    } finally {
      await adminMounted.unmount();
    }
  });
});
