import { erpRepo } from "@/lib/storage/repository";

export async function listCampuses() {
  const db = erpRepo.getDatabase();
  return [...db.tables.campuses]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
}
