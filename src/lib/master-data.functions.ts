import { z } from "zod";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";

const rowSchema = z.object({
  rowNumber: z.number(),
  full_name: z.string().trim().min(1),
  admission_no: z.string().trim().optional().nullable(),
  grade: z.string().trim().min(1),
  section: z.string().trim().min(1),
  roll_no: z.number().int().nonnegative().optional().nullable(),
  dob: z.string().trim().optional().nullable(),
  gender: z.string().trim().optional().nullable(),
  blood_group: z.string().trim().optional().nullable(),
  house: z.string().trim().optional().nullable(),
  father_name: z.string().trim().optional().nullable(),
  father_phone: z.string().trim().optional().nullable(),
  father_email: z.string().trim().optional().nullable(),
  father_occupation: z.string().trim().optional().nullable(),
  mother_name: z.string().trim().optional().nullable(),
  mother_phone: z.string().trim().optional().nullable(),
  mother_email: z.string().trim().optional().nullable(),
  mother_occupation: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
});

export type MasterRow = z.infer<typeof rowSchema>;

const inputSchema = z.object({
  rows: z.array(rowSchema).min(1).max(2000),
  campusId: z.string().uuid().optional().nullable(),
});

export type ImportOutcome = {
  rowNumber: number;
  name: string;
  result: "created" | "updated" | "review" | "error";
  detail: string;
};

function normalise(v: string | null | undefined) {
  return (v ?? "").trim().toLowerCase();
}

export async function importStudentMasterData(input: { data: z.input<typeof inputSchema> }) {
  const data = inputSchema.parse(input.data);
  const user = erpRepo.getCurrentUser();
  if (!user) throw new Error("Sign in required.");
  const roles = erpRepo.getUserRoleAssignments(user.id);
  const roleKeys = roles.map((r) => r.role);
  const isSystem = roleKeys.some((r) => r === "system_admin" || r === "ceo");
  const campusAdmin = roles.find((r) => r.role === "campus_admin");
  if (!isSystem && !campusAdmin) {
    throw new Error("Forbidden: master data import requires an admin role.");
  }
  if (!hasRolePermission(roleKeys, "manage_students_master")) {
    throw new Error("Forbidden: missing manage_students_master permission.");
  }

  let campusId = data.campusId ?? campusAdmin?.campus_id ?? null;
  if (!campusId) {
    const branches = erpRepo.getAccessibleBranches(user.id);
    campusId = branches[0]?.id ?? null;
  }
  if (!campusId) throw new Error("No campus assigned to this admin account.");
  if (!erpRepo.canAccessBranch(user.id, campusId)) {
    throw new Error("Forbidden: you can only import students for your own campus.");
  }

  const outcomes: ImportOutcome[] = [];
  let created = 0;
  let updated = 0;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    const classes = new Map<string, string>();
    for (const c of db.tables.classes) {
      if (c.campus_id === campusId) {
        classes.set(`${normalise(c.grade)}|${normalise(c.section)}`, c.id);
      }
    }

    const classIds = new Set(classes.values());
    const roster = db.tables.students.filter((s) => classIds.has(s.class_id));

    for (const row of data.rows) {
      const key = `${normalise(row.grade)}|${normalise(row.section)}`;
      let classId = classes.get(key);
      if (!classId) {
        classId = makeUuid();
        db.tables.classes.push({
          id: classId,
          campus_id: campusId,
          grade: row.grade.trim(),
          section: row.section.trim(),
          subject: null,
          class_teacher_id: null,
          created_at: now,
          updated_at: now,
        });
        classes.set(key, classId);
        classIds.add(classId);
      }

      const admission = (row.admission_no ?? "").trim();
      let match = admission
        ? roster.find((s) => normalise(s.admission_no) === normalise(admission))
        : undefined;

      if (!match) {
        const nameMatches = roster.filter(
          (s) => normalise(s.full_name) === normalise(row.full_name) && s.class_id === classId,
        );
        if (nameMatches.length > 1) {
          outcomes.push({
            rowNumber: row.rowNumber,
            name: row.full_name,
            result: "review",
            detail: "Multiple students share this name in the class — resolve manually.",
          });
          continue;
        }
        if (nameMatches.length === 1) {
          match = nameMatches[0];
          if (
            admission &&
            match?.admission_no &&
            normalise(match.admission_no) !== normalise(admission)
          ) {
            outcomes.push({
              rowNumber: row.rowNumber,
              name: row.full_name,
              result: "review",
              detail: `Name matches an existing student with a different admission number (${match.admission_no}).`,
            });
            continue;
          }
        }
      }

      const patch: Record<string, any> = {
        class_id: classId,
        campus_id: campusId,
        full_name: row.full_name.trim(),
        updated_at: now,
      };
      const optional: [string, unknown][] = [
        ["admission_no", admission || undefined],
        ["roll_no", row.roll_no ?? undefined],
        ["dob", row.dob || undefined],
        ["gender", row.gender || undefined],
        ["blood_group", row.blood_group || undefined],
        ["house", row.house || undefined],
        ["father_name", row.father_name || undefined],
        ["father_phone", row.father_phone || undefined],
        ["father_email", row.father_email || undefined],
        ["father_occupation", row.father_occupation || undefined],
        ["mother_name", row.mother_name || undefined],
        ["mother_phone", row.mother_phone || undefined],
        ["mother_email", row.mother_email || undefined],
        ["mother_occupation", row.mother_occupation || undefined],
        ["address", row.address || undefined],
      ];
      for (const [k, v] of optional) if (v !== undefined) patch[k] = v;

      if (match) {
        Object.assign(match, patch);
        updated += 1;
        outcomes.push({
          rowNumber: row.rowNumber,
          name: row.full_name,
          result: "updated",
          detail: "Profile updated",
        });
      } else {
        const inserted = {
          id: makeUuid(),
          class_id: classId,
          campus_id: campusId,
          user_id: null,
          full_name: row.full_name.trim(),
          admission_no: admission || `AUTO-${Date.now()}-${row.rowNumber}`,
          roll_no: row.roll_no ?? 0,
          dob: row.dob ?? null,
          gender: row.gender ?? null,
          blood_group: row.blood_group ?? null,
          house: row.house ?? null,
          father_name: row.father_name ?? null,
          father_phone: row.father_phone ?? null,
          father_email: row.father_email ?? null,
          father_occupation: row.father_occupation ?? null,
          mother_name: row.mother_name ?? null,
          mother_phone: row.mother_phone ?? null,
          mother_email: row.mother_email ?? null,
          mother_occupation: row.mother_occupation ?? null,
          address: row.address ?? null,
          photo_url: null,
          is_portal_demo: false,
          created_at: now,
          updated_at: now,
        };
        db.tables.students.push(inserted);
        roster.push(inserted);
        created += 1;
        outcomes.push({
          rowNumber: row.rowNumber,
          name: row.full_name,
          result: "created",
          detail: "Profile created",
        });
      }
    }
  });

  return {
    processed: data.rows.length,
    created,
    updated,
    review: outcomes.filter((o) => o.result === "review").length,
    errors: outcomes.filter((o) => o.result === "error").length,
    outcomes,
  };
}
