import {
  LayoutDashboard,
  Megaphone,
  BookOpen,
  CalendarCheck,
  Calendar,
  Wallet,
  FolderOpen,
  Images,
  User,
  Settings,
  Utensils,
  Bus,
  GraduationCap,
  Users,
  ClipboardList,
  School,
  BarChart3,
  Database,
  Clock,
  ClipboardCheck,
  NotebookPen,
  Building2,
  Briefcase,
  UserCheck,
  Award,
  TrendingUp,
  PieChart,
  ShieldAlert,
  Layers,
  AlertTriangle,
  Sparkles,
  FileSpreadsheet,
  HelpCircle,
  Bell,
  MessageSquare,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { hasRolePermission } from "@/lib/permissions";
import type { AppRole, PermissionKey } from "@/lib/storage/types";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  mobileLabel?: string;
  group?: string;
  permission?: PermissionKey | PermissionKey[];
  hash?: string;
};

export const studentNav: NavItem[] = [
  {
    to: "/dashboard",
    label: "Dashboard",
    mobileLabel: "Dashboard",
    group: "Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/noticeboard",
    label: "Noticeboard",
    mobileLabel: "Noticeboard",
    group: "Communication",
    icon: Megaphone,
  },
  {
    to: "/homework",
    label: "Homework",
    mobileLabel: "Homework",
    group: "Academics & Schedule",
    icon: BookOpen,
  },
  {
    to: "/attendance",
    label: "Attendance",
    mobileLabel: "Attendance",
    group: "Academics & Schedule",
    icon: CalendarCheck,
  },
  {
    to: "/timetable",
    label: "Timetable",
    mobileLabel: "Timetable",
    group: "Academics & Schedule",
    icon: Clock,
  },
  {
    to: "/calendar",
    label: "Calendar",
    mobileLabel: "Calendar",
    group: "Academics & Schedule",
    icon: Calendar,
  },
  {
    to: "/academics",
    label: "Academics",
    mobileLabel: "Academics",
    group: "Academics & Schedule",
    icon: GraduationCap,
  },
  {
    to: "/diary",
    label: "Diary",
    mobileLabel: "Diary",
    group: "Academics & Schedule",
    icon: NotebookPen,
  },
  {
    to: "/library",
    label: "Library & Books",
    mobileLabel: "Library",
    group: "Academics & Schedule",
    icon: BookOpen,
  },
  {
    to: "/fees",
    label: "Fee Details",
    mobileLabel: "Fees",
    group: "Campus & Account",
    icon: Wallet,
  },
  {
    to: "/documents",
    label: "Documents",
    mobileLabel: "Documents",
    group: "Campus & Account",
    icon: FolderOpen,
  },
  {
    to: "/gallery",
    label: "Gallery",
    mobileLabel: "Gallery",
    group: "Campus & Account",
    icon: Images,
  },
  {
    to: "/cafeteria",
    label: "Cafeteria",
    mobileLabel: "Cafeteria",
    group: "Campus & Account",
    icon: Utensils,
  },
  { to: "/bus", label: "Bus Tracking", mobileLabel: "Bus", group: "Campus & Account", icon: Bus },
  {
    to: "/profile",
    label: "Profile",
    mobileLabel: "Profile",
    group: "Campus & Account",
    icon: User,
  },
  {
    to: "/settings",
    label: "Settings",
    mobileLabel: "Settings",
    group: "Campus & Account",
    icon: Settings,
  },
];

export const dockNav: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", mobileLabel: "Dashboard", icon: LayoutDashboard },
  { to: "/noticeboard", label: "Noticeboard", mobileLabel: "Noticeboard", icon: Megaphone },
  { to: "/homework", label: "Homework", mobileLabel: "Homework", icon: BookOpen },
  { to: "/profile", label: "Profile", mobileLabel: "Profile", icon: User },
];

export const teacherNav: NavItem[] = [
  {
    to: "/teacher-portal",
    label: "Dashboard",
    mobileLabel: "Dashboard",
    group: "Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/teacher-portal/classes",
    label: "Classes",
    mobileLabel: "Classes",
    group: "Teaching & Classes",
    icon: School,
  },
  {
    to: "/teacher-portal/students",
    label: "Students",
    mobileLabel: "Students",
    group: "Teaching & Classes",
    icon: Users,
  },
  {
    to: "/teacher-portal/attendance",
    label: "Class Attendance",
    mobileLabel: "Attendance",
    group: "Teaching & Classes",
    permission: "mark_assigned_attendance",
    icon: CalendarCheck,
  },
  {
    to: "/teacher-portal/parents",
    label: "Parent Requests",
    mobileLabel: "Parents",
    group: "Teaching & Classes",
    permission: ["staff_review_parent_leave", "staff_respond_parent_messages"],
    icon: MessageSquare,
  },
  {
    to: "/teacher-portal/planner",
    label: "Curriculum",
    mobileLabel: "Curriculum",
    group: "Teaching & Classes",
    permission: "manage_curriculum",
    icon: ClipboardList,
  },
  {
    to: "/teacher-portal/classwork",
    label: "Classwork",
    mobileLabel: "Classwork",
    group: "Teaching & Classes",
    permission: "manage_classwork",
    icon: GraduationCap,
  },
  {
    to: "/teacher-portal/homework",
    label: "Homework",
    mobileLabel: "Homework",
    group: "Teaching & Classes",
    icon: BookOpen,
  },
  {
    to: "/teacher-portal/library",
    label: "Library Catalogue",
    mobileLabel: "Library",
    group: "Teaching & Classes",
    icon: BookOpen,
  },
  {
    to: "/teacher-portal/diary",
    label: "Student Diary",
    mobileLabel: "Diary",
    group: "Teaching & Classes",
    permission: "manage_diary",
    icon: NotebookPen,
  },
  {
    to: "/teacher-portal/magical-moments",
    label: "Magical Moments",
    mobileLabel: "Moments",
    group: "Teaching & Classes",
    permission: "manage_magical_moments",
    icon: Sparkles,
  },
  {
    to: "/teacher-portal/assessment",
    label: "Assessment",
    mobileLabel: "Assessment",
    group: "Evaluation & Reports",
    permission: "manage_assessments",
    icon: ClipboardCheck,
  },
  {
    to: "/teacher-portal/examinations",
    label: "Exams & Marks Entry",
    mobileLabel: "Exams",
    group: "Evaluation & Reports",
    permission: ["exam_enter_marks", "exam_view"],
    icon: GraduationCap,
  },
  {
    to: "/teacher-portal/cce",
    label: "CCE Assessment",
    mobileLabel: "CCE",
    group: "Evaluation & Reports",
    permission: "manage_cce",
    icon: Award,
  },
  {
    to: "/teacher-portal/pupa",
    label: "PUPA Reports",
    mobileLabel: "PUPA",
    group: "Evaluation & Reports",
    icon: BarChart3,
  },
  {
    to: "/teacher-portal/reports",
    label: "Reports",
    mobileLabel: "Reports",
    group: "Evaluation & Reports",
    permission: "view_academic_reports",
    icon: FileSpreadsheet,
  },
  {
    to: "/teacher-portal/notices",
    label: "Notice Board",
    mobileLabel: "Notices",
    group: "Schedule & Account",
    icon: Megaphone,
  },
  {
    to: "/teacher-portal/timetable",
    label: "Timetable",
    mobileLabel: "Timetable",
    group: "Schedule & Account",
    icon: Clock,
  },
  {
    to: "/teacher-portal/calendar",
    label: "Calendar",
    mobileLabel: "Calendar",
    group: "Schedule & Account",
    icon: Calendar,
  },
  {
    to: "/teacher-portal/my-attendance",
    label: "My Attendance",
    mobileLabel: "My Attend",
    group: "Schedule & Account",
    icon: UserCheck,
  },
  {
    to: "/teacher-portal/regularization",
    label: "Regularization",
    mobileLabel: "Regularize",
    group: "Schedule & Account",
    icon: ClipboardCheck,
  },
  {
    to: "/teacher-portal/profile",
    label: "Self-Service & Profile",
    mobileLabel: "Self-Service",
    group: "Schedule & Account",
    icon: User,
  },
];

export const teacherDockNav: NavItem[] = [
  { to: "/teacher-portal", label: "Dashboard", mobileLabel: "Dashboard", icon: LayoutDashboard },
  {
    to: "/teacher-portal/attendance",
    label: "Class Attendance",
    mobileLabel: "Attendance",
    permission: "mark_assigned_attendance",
    icon: CalendarCheck,
  },
  {
    to: "/teacher-portal/classwork",
    label: "Classwork",
    mobileLabel: "Classwork",
    permission: "manage_classwork",
    icon: GraduationCap,
  },
  { to: "/teacher-portal/notices", label: "Notice Board", mobileLabel: "Notices", icon: Megaphone },
];

export const staffNav: NavItem[] = [
  {
    to: "/staff-portal",
    label: "Dashboard",
    mobileLabel: "Dashboard",
    group: "Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/staff-portal/students",
    label: "Students",
    mobileLabel: "Students",
    group: "People & Attendance",
    icon: Users,
  },
  {
    to: "/staff-portal/parents",
    label: "Parents & Guardians",
    mobileLabel: "Parents",
    group: "People & Attendance",
    permission: [
      "staff_manage_parents",
      "staff_review_parent_leave",
      "staff_respond_parent_messages",
    ],
    icon: UsersRound,
  },
  {
    to: "/staff-portal/teachers",
    label: "Teachers",
    mobileLabel: "Teachers",
    group: "People & Attendance",
    icon: GraduationCap,
  },
  {
    to: "/staff-portal/classes",
    label: "Classes",
    mobileLabel: "Classes",
    group: "People & Attendance",
    icon: School,
  },
  {
    to: "/staff-portal/attendance",
    label: "Student Attendance",
    mobileLabel: "Attendance",
    group: "People & Attendance",
    icon: CalendarCheck,
  },
  {
    to: "/staff-portal/teacher-attendance",
    label: "Teacher Attendance",
    mobileLabel: "Staff Attend",
    group: "People & Attendance",
    icon: Clock,
  },
  {
    to: "/staff-portal/regularization",
    label: "Regularization",
    mobileLabel: "Regularize",
    group: "People & Attendance",
    icon: ClipboardCheck,
  },
  {
    to: "/staff-portal/curriculum",
    label: "Curriculum",
    mobileLabel: "Curriculum",
    group: "Academics & Evaluation",
    permission: "manage_curriculum",
    icon: ClipboardList,
  },
  {
    to: "/staff-portal/classwork",
    label: "Classwork",
    mobileLabel: "Classwork",
    group: "Academics & Evaluation",
    permission: "manage_classwork",
    icon: BookOpen,
  },
  {
    to: "/staff-portal/homework",
    label: "Homework",
    mobileLabel: "Homework",
    group: "Academics & Evaluation",
    icon: ClipboardList,
  },
  {
    to: "/staff-portal/diary",
    label: "Student Diary",
    mobileLabel: "Diary",
    group: "Academics & Evaluation",
    permission: "manage_diary",
    icon: NotebookPen,
  },
  {
    to: "/staff-portal/magical-moments",
    label: "Magical Moments",
    mobileLabel: "Moments",
    group: "Academics & Evaluation",
    permission: "manage_magical_moments",
    icon: Sparkles,
  },
  {
    to: "/staff-portal/assessment",
    label: "Assessment",
    mobileLabel: "Assessment",
    group: "Academics & Evaluation",
    permission: "manage_assessments",
    icon: ClipboardCheck,
  },
  {
    to: "/staff-portal/examinations",
    label: "Exams & Report Cards",
    mobileLabel: "Exams",
    group: "Academics & Evaluation",
    permission: ["exam_view", "exam_create", "rc_generate", "rc_manage_templates"],
    icon: GraduationCap,
  },
  {
    to: "/staff-portal/publications",
    label: "School Documents",
    mobileLabel: "Publications",
    group: "Academics & Evaluation",
    permission: ["doc_upload", "doc_edit_metadata", "doc_publish_public", "doc_view_restricted"],
    icon: FolderOpen,
  },
  {
    to: "/staff-portal/cce",
    label: "CCE Assessment",
    mobileLabel: "CCE",
    group: "Academics & Evaluation",
    permission: "manage_cce",
    icon: Award,
  },
  {
    to: "/staff-portal/reports",
    label: "Reports",
    mobileLabel: "Reports",
    group: "Academics & Evaluation",
    permission: "view_academic_reports",
    icon: FileSpreadsheet,
  },
  {
    to: "/staff-portal/enquiry",
    label: "Enquiry",
    mobileLabel: "Enquiry",
    group: "Admissions, Finance & Operations",
    permission: "manage_enquiries",
    icon: HelpCircle,
  },
  {
    to: "/staff-portal/admissions",
    label: "Admissions",
    mobileLabel: "Admissions",
    group: "Admissions, Finance & Operations",
    permission: "admissions_view",
    icon: ClipboardCheck,
  },
  {
    to: "/staff-portal/fee-setup",
    label: "Fee Setup",
    mobileLabel: "Fee Setup",
    group: "Admissions, Finance & Operations",
    permission: "manage_fees",
    icon: Wallet,
  },
  {
    to: "/staff-portal/fee-collection",
    label: "Fee Collection",
    mobileLabel: "Fees",
    group: "Admissions, Finance & Operations",
    permission: "manage_fees",
    icon: Briefcase,
  },
  {
    to: "/staff-portal/cafeteria-booklets",
    label: "Cafeteria Booklets",
    mobileLabel: "Cafeteria",
    group: "Admissions, Finance & Operations",
    permission: "manage_cafeteria_booklets",
    icon: Utensils,
  },
  {
    to: "/staff-portal/transport",
    label: "Transport",
    mobileLabel: "Transport",
    group: "Admissions, Finance & Operations",
    permission: [
      "transport_view",
      "transport_manage_fleet",
      "transport_manage_routes",
      "transport_manage_allocations",
      "transport_manage_trips",
    ],
    icon: Bus,
  },
  {
    to: "/staff-portal/library",
    label: "Library Management",
    mobileLabel: "Library",
    group: "Admissions, Finance & Operations",
    permission: [
      "view_library_dashboard",
      "manage_library_catalogue",
      "manage_library_copies",
      "issue_library_books",
    ],
    icon: BookOpen,
  },
  {
    to: "/staff-portal/notices",
    label: "Notice Board",
    mobileLabel: "Notices",
    group: "Admissions, Finance & Operations",
    icon: Megaphone,
  },
  {
    to: "/staff-portal/calendar",
    label: "Calendar",
    mobileLabel: "Calendar",
    group: "Admissions, Finance & Operations",
    icon: Calendar,
  },
  {
    to: "/staff-portal/lifecycle",
    label: "Academic Year & Rollover",
    mobileLabel: "Lifecycle",
    group: "Administration & Account",
    permission: ["manage_academic_years", "promote_students"],
    icon: Layers,
  },
  {
    to: "/staff-portal/student-development",
    label: "Student Development",
    mobileLabel: "Development",
    group: "Academics & Evaluation",
    permission: [
      "manage_student_development",
      "view_student_behavior",
      "manage_student_behavior",
      "manage_counselling",
    ],
    icon: Award,
  },
  {
    to: "/staff-portal/master-data",
    label: "Master & Permissions",
    mobileLabel: "Master Data",
    group: "Administration & Account",
    permission: ["manage_students_master", "manage_permissions"],
    icon: Database,
  },
  {
    to: "/staff-portal/timetable",
    label: "Timetable",
    mobileLabel: "Timetable",
    group: "Administration & Account",
    icon: Clock,
  },
  {
    to: "/staff-portal/self-service",
    label: "My HR & Self-Service",
    mobileLabel: "My HR",
    group: "Administration & Account",
    permission: "employee_self_service",
    icon: UserCheck,
  },
  {
    to: "/staff-portal/profile",
    label: "Profile",
    mobileLabel: "Profile",
    group: "Administration & Account",
    icon: User,
  },
];

export const staffDockNav: NavItem[] = [
  { to: "/staff-portal", label: "Dashboard", mobileLabel: "Dashboard", icon: LayoutDashboard },
  { to: "/staff-portal/students", label: "Students", mobileLabel: "Students", icon: Users },
  {
    to: "/staff-portal/attendance",
    label: "Student Attendance",
    mobileLabel: "Attendance",
    icon: CalendarCheck,
  },
  { to: "/staff-portal/notices", label: "Notice Board", mobileLabel: "Notices", icon: Megaphone },
];

export const hrNav: NavItem[] = [
  {
    to: "/hr-portal",
    label: "HR Overview",
    mobileLabel: "Overview",
    group: "Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/hr-portal/directory",
    label: "Employee Directory",
    mobileLabel: "Directory",
    group: "People & Operations",
    icon: Users,
  },
  {
    to: "/hr-portal/departments",
    label: "Departments & Roles",
    mobileLabel: "Departments",
    group: "People & Operations",
    icon: Layers,
  },
  {
    to: "/hr-portal/attendance-leave",
    label: "Attendance & Leave",
    mobileLabel: "Leaves",
    group: "People & Operations",
    icon: CalendarCheck,
  },
  {
    to: "/hr-portal/payroll",
    label: "Payroll & Compensation",
    mobileLabel: "Payroll",
    group: "People & Operations",
    permission: ["hr_view_compensation", "hr_manage_payroll", "hr_approve_payroll"],
    icon: Wallet,
  },
  {
    to: "/hr-portal/calendar",
    label: "Calendar",
    mobileLabel: "Calendar",
    group: "People & Operations",
    icon: Calendar,
  },
  {
    to: "/hr-portal/recruitment",
    label: "Recruitment & Onboarding",
    mobileLabel: "Hiring",
    group: "People & Operations",
    permission: "hr_manage_recruitment",
    icon: Briefcase,
  },
  {
    to: "/hr-portal/performance",
    label: "Appraisals",
    mobileLabel: "Appraisals",
    group: "Growth & Compliance",
    permission: "hr_manage_performance",
    icon: Award,
  },
  {
    to: "/hr-portal/training",
    label: "Training & PD",
    mobileLabel: "Training",
    group: "Growth & Compliance",
    permission: "hr_manage_training",
    icon: GraduationCap,
  },
  {
    to: "/hr-portal/documents",
    label: "Document Vault",
    mobileLabel: "Documents",
    group: "Growth & Compliance",
    permission: "hr_manage_documents",
    icon: FolderOpen,
  },
  {
    to: "/hr-portal/reports",
    label: "HR Reports & Analytics",
    mobileLabel: "Reports",
    group: "Growth & Compliance",
    permission: "hr_view_analytics",
    icon: PieChart,
  },
  {
    to: "/hr-portal/settings",
    label: "HR Policies & Setup",
    mobileLabel: "HR Setup",
    group: "Account",
    permission: "hr_configure_policies",
    icon: Settings,
  },
  {
    to: "/hr-portal/profile",
    label: "Profile & Self-Service",
    mobileLabel: "Profile",
    group: "Account",
    icon: User,
  },
];

export const hrDockNav: NavItem[] = [
  { to: "/hr-portal", label: "HR Overview", mobileLabel: "Overview", icon: LayoutDashboard },
  {
    to: "/hr-portal/directory",
    label: "Employee Directory",
    mobileLabel: "Directory",
    icon: Users,
  },
  {
    to: "/hr-portal/attendance-leave",
    label: "Attendance & Leave",
    mobileLabel: "Leaves",
    icon: CalendarCheck,
  },
  {
    to: "/hr-portal/recruitment",
    label: "Recruitment & Onboarding",
    mobileLabel: "Hiring",
    icon: Briefcase,
  },
];

export const ceoNav: NavItem[] = [
  {
    to: "/ceo-portal",
    label: "Executive Overview",
    mobileLabel: "Overview",
    group: "Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/ceo-portal/branches",
    label: "Branches & Performance",
    mobileLabel: "Branches",
    group: "Organisation & Finance",
    icon: Building2,
  },
  {
    to: "/ceo-portal/finance",
    label: "Fees & Financials",
    mobileLabel: "Finance",
    group: "Organisation & Finance",
    icon: Wallet,
  },
  {
    to: "/ceo-portal/workforce",
    label: "Workforce Strength",
    mobileLabel: "Workforce",
    group: "Organisation & Finance",
    icon: UserCheck,
  },
  {
    to: "/ceo-portal/operations",
    label: "Tasks, Events & Alerts",
    mobileLabel: "Alerts",
    group: "Operations & Insights",
    icon: AlertTriangle,
  },
  {
    to: "/ceo-portal/calendar",
    label: "Calendar",
    mobileLabel: "Calendar",
    group: "Operations & Insights",
    icon: Calendar,
  },
  {
    to: "/ceo-portal/reports",
    label: "Consolidated Reports",
    mobileLabel: "Reports",
    group: "Operations & Insights",
    icon: TrendingUp,
  },
  {
    to: "/ceo-portal/profile",
    label: "Profile",
    mobileLabel: "Profile",
    group: "Account",
    icon: User,
  },
];

export const ceoDockNav: NavItem[] = [
  {
    to: "/ceo-portal",
    label: "Executive Overview",
    mobileLabel: "Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/ceo-portal/branches",
    label: "Branches & Performance",
    mobileLabel: "Branches",
    icon: Building2,
  },
  { to: "/ceo-portal/finance", label: "Fees & Financials", mobileLabel: "Finance", icon: Wallet },
  {
    to: "/ceo-portal/operations",
    label: "Tasks, Events & Alerts",
    mobileLabel: "Alerts",
    icon: AlertTriangle,
  },
];

export const securityNav: NavItem[] = [
  {
    to: "/security-portal",
    label: "Gate Operations",
    mobileLabel: "Gate Log",
    group: "Gate Operations",
    icon: ShieldAlert,
  },
  {
    to: "/security-portal/calendar",
    label: "Calendar",
    mobileLabel: "Calendar",
    group: "Gate Operations",
    icon: Calendar,
  },
  {
    to: "/security-portal/profile",
    label: "Profile",
    mobileLabel: "Profile",
    group: "Account",
    icon: User,
  },
];

export const securityDockNav: NavItem[] = [
  { to: "/security-portal", label: "Gate Operations", mobileLabel: "Gate Log", icon: ShieldAlert },
  {
    to: "/security-portal",
    hash: "visitors",
    label: "Visitor Register",
    mobileLabel: "Visitors",
    icon: Users,
  },
  {
    to: "/security-portal",
    hash: "buses",
    label: "Bus Gate Checks",
    mobileLabel: "Buses",
    icon: Bus,
  },
  { to: "/security-portal/profile", label: "Profile", mobileLabel: "Profile", icon: User },
];

export const securityDrawerExtraNav: NavItem[] = [
  {
    to: "/security-portal",
    hash: "incidents",
    label: "Incident & Watch Log",
    mobileLabel: "Incidents",
    group: "Gate Modules",
    icon: AlertTriangle,
  },
];

export const parentNav: NavItem[] = [
  {
    to: "/parent-portal",
    label: "Overview",
    mobileLabel: "Home",
    group: "Family Overview",
    icon: LayoutDashboard,
  },
  {
    to: "/parent-portal/children",
    label: "Children & Guardians",
    mobileLabel: "Children",
    group: "Family Overview",
    icon: UsersRound,
  },
  {
    to: "/parent-portal/attendance",
    label: "Attendance & Leave",
    mobileLabel: "Attendance",
    group: "Student Progress",
    icon: CalendarCheck,
  },
  {
    to: "/parent-portal/academics",
    label: "Homework, Exams & Reports",
    mobileLabel: "Academics",
    group: "Student Progress",
    icon: GraduationCap,
  },
  {
    to: "/parent-portal/library",
    label: "Library & Books",
    mobileLabel: "Library",
    group: "Student Progress",
    icon: BookOpen,
  },
  {
    to: "/parent-portal/fees",
    label: "Fees & Receipts",
    mobileLabel: "Fees",
    group: "Campus & Finance",
    icon: Wallet,
  },
  {
    to: "/parent-portal/transport",
    label: "Transport & Route",
    mobileLabel: "Transport",
    group: "Campus & Finance",
    icon: Bus,
  },
  {
    to: "/parent-portal/documents",
    label: "School Documents",
    mobileLabel: "Documents",
    group: "Campus & Finance",
    icon: FolderOpen,
  },
  {
    to: "/parent-portal/messages",
    label: "Communication Centre",
    mobileLabel: "Messages",
    group: "Communication & Account",
    icon: MessageSquare,
  },
  {
    to: "/parent-portal/notifications",
    label: "Notifications",
    mobileLabel: "Alerts",
    group: "Communication & Account",
    icon: Bell,
  },
  {
    to: "/parent-portal/profile",
    label: "Guardian Profile",
    mobileLabel: "Profile",
    group: "Communication & Account",
    icon: User,
  },
];

export const parentDockNav: NavItem[] = [
  { to: "/parent-portal", label: "Overview", mobileLabel: "Home", icon: LayoutDashboard },
  {
    to: "/parent-portal/attendance",
    label: "Attendance & Leave",
    mobileLabel: "Leave",
    icon: CalendarCheck,
  },
  {
    to: "/parent-portal/messages",
    label: "Communication Centre",
    mobileLabel: "Messages",
    icon: MessageSquare,
  },
  { to: "/parent-portal/fees", label: "Fees & Receipts", mobileLabel: "Fees", icon: Wallet },
];

export function navItemKey(item: Pick<NavItem, "to" | "hash">): string {
  return item.hash ? `${item.to}#${item.hash}` : item.to;
}

export function isNavItemAuthorized(item: NavItem, roles: AppRole[]): boolean {
  if (roles.length === 0) return false;
  if (!item.permission) return true;
  if (Array.isArray(item.permission)) {
    return item.permission.some((key) => hasRolePermission(roles, key));
  }
  return hasRolePermission(roles, item.permission);
}

export interface ResolvedPortalNavigation {
  sidebarItems: NavItem[];
  mobileDockItems: NavItem[];
  mobileDrawerItems: NavItem[];
}

export function resolvePortalNavigation(opts: {
  nav: NavItem[];
  dock: NavItem[];
  roles: AppRole[];
  extraDrawerItems?: NavItem[];
}): ResolvedPortalNavigation {
  const sidebarItems = opts.nav.filter((item) => isNavItemAuthorized(item, opts.roles));
  const authorizedDock = opts.dock.filter((item) => isNavItemAuthorized(item, opts.roles));

  const mobileDockItems: NavItem[] = [...authorizedDock].slice(0, 4);
  if (mobileDockItems.length < 4) {
    const usedKeys = new Set(mobileDockItems.map(navItemKey));
    for (const candidate of sidebarItems) {
      if (mobileDockItems.length >= 4) break;
      if (!usedKeys.has(navItemKey(candidate))) {
        mobileDockItems.push(candidate);
        usedKeys.add(navItemKey(candidate));
      }
    }
  }

  const dockKeys = new Set(mobileDockItems.map(navItemKey));
  const drawerCandidates = [
    ...sidebarItems,
    ...(opts.extraDrawerItems ?? []).filter((item) => isNavItemAuthorized(item, opts.roles)),
  ];

  const seenDrawer = new Set<string>();
  const mobileDrawerItems: NavItem[] = [];
  for (const item of drawerCandidates) {
    const key = navItemKey(item);
    if (dockKeys.has(key) || seenDrawer.has(key)) continue;
    seenDrawer.add(key);
    mobileDrawerItems.push(item);
  }

  return {
    sidebarItems,
    mobileDockItems,
    mobileDrawerItems,
  };
}

export interface PortalWorkspaceOption {
  to: string;
  label: string;
  visible: boolean;
}

export function getSwitchablePortalWorkspaces(roles: AppRole[]): PortalWorkspaceOption[] {
  const isSysAdmin = roles.includes("system_admin");
  const isCeo = roles.includes("ceo");
  return [
    { to: "/ceo-portal", label: "CEO Executive Portal", visible: isSysAdmin || isCeo },
    { to: "/hr-portal", label: "HR & Workforce Portal", visible: isSysAdmin || isCeo },
    { to: "/staff-portal", label: "School Admin Portal", visible: isSysAdmin },
    { to: "/teacher-portal", label: "Teacher Portal", visible: isSysAdmin },
    { to: "/security-portal", label: "Security Gate Portal", visible: isSysAdmin },
    { to: "/parent-portal", label: "Parent Portal", visible: isSysAdmin },
    { to: "/dashboard", label: "Student Portal", visible: isSysAdmin },
  ].filter((p) => p.visible);
}
