import { z } from "zod";
import { erpRepo } from "@/lib/storage/repository";

const appRoleSchema = z.enum([
  "student",
  "parent",
  "teacher",
  "campus_admin",
  "hr_admin",
  "ceo",
  "security_staff",
  "system_admin",
]);

const demoRegistrationSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(255)
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .regex(/[A-Z]/, "Password needs an uppercase letter.")
    .regex(/[a-z]/, "Password needs a lowercase letter.")
    .regex(/[0-9]/, "Password needs a number."),
  role: appRoleSchema,
  campusId: z.string().uuid().nullable().optional(),
  grade: z.string().trim().max(24).optional(),
  section: z.string().trim().max(24).optional(),
  studentId: z.string().trim().max(48).optional(),
});

export async function seedDemoAccounts(_opts?: unknown) {
  const db = erpRepo.getDatabase();
  return {
    ok: true,
    results: db.users.map((u) => ({
      email: u.email,
      status: "updated" as const,
      userId: u.id,
    })),
    failures: [] as string[],
  };
}

export async function createDevelopmentAccount(input: {
  data: z.input<typeof demoRegistrationSchema>;
}) {
  const data = demoRegistrationSchema.parse(input.data);
  if (data.role !== "system_admin" && data.role !== "ceo" && !data.campusId) {
    throw new Error("Campus is required for this account type.");
  }
  erpRepo.createAccount({
    fullName: data.fullName,
    email: data.email,
    password: data.password,
    role: data.role,
    campusId: data.role === "system_admin" || data.role === "ceo" ? null : (data.campusId ?? null),
    grade: data.grade,
    section: data.section,
    studentId: data.studentId,
  });
  return { ok: true, email: data.email, role: data.role };
}
