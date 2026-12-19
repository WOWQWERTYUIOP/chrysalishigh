import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { getAttendanceOverview } from "@/lib/staff-admin.functions";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { AttendanceWorkspace } from "@/components/portal/attendance-workspace";
import { SectionCard } from "@/components/portal/ui-kit";

export const Route = createFileRoute("/staff-portal/attendance")({
  validateSearch: (search: Record<string, unknown>): { classId?: string; date?: string } => ({
    classId: typeof search.classId === "string" ? search.classId : undefined,
    date: typeof search.date === "string" ? search.date : undefined,
  }),
  component: AttendanceOverview,
});

function AttendanceOverview() {
  const { classId, date } = Route.useSearch();
  const { data, isLoading } = useQuery({
    queryKey: ["staff-attendance"],
    queryFn: () => getAttendanceOverview({ data: {} }),
    staleTime: 30_000,
  });

  const maxTotal = Math.max(1, ...(data?.days ?? []).map((d: any) => d.total));

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin"
        title="Student attendance & section marking"
        description="Review 7-day campus attendance trends and drill into any class section to mark or inspect records."
      />

      <SectionCard title="Last 7 days campus trend" description="Present · Late · Absent">
        {isLoading ? (
          <div className="h-36 animate-pulse rounded-[12px] bg-paper-2" />
        ) : (data?.days ?? []).every((d: any) => d.total === 0) ? (
          <div className="py-6 text-center text-sm text-[color:var(--ink-soft)]">
            No attendance recorded in the last 7 days.
          </div>
        ) : (
          <div className="flex items-end gap-3">
            {data!.days.map((d: any) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-2">
                <div className="relative flex h-28 w-full items-end overflow-hidden rounded-[10px] bg-paper-2">
                  {d.total > 0 ? (
                    <div
                      className="flex w-full flex-col-reverse"
                      style={{ height: `${(d.total / maxTotal) * 100}%` }}
                    >
                      <div
                        className="bg-[color:var(--signal)]"
                        style={{ height: `${(d.present / d.total) * 100}%` }}
                      />
                      <div
                        className="bg-[color:var(--ember)]"
                        style={{ height: `${(d.late / d.total) * 100}%` }}
                      />
                      <div
                        className="bg-red-400/70"
                        style={{ height: `${(d.absent / d.total) * 100}%` }}
                      />
                    </div>
                  ) : null}
                </div>
                <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">
                  {new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, {
                    weekday: "short",
                  })}
                </div>
                <div className="text-xs font-medium">{d.rate == null ? "—" : `${d.rate}%`}</div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <AttendanceWorkspace initialClassId={classId} initialDate={date} />
    </div>
  );
}
