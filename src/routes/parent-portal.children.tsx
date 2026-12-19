import { createFileRoute } from "@tanstack/react-router";
import { Check, ShieldOff, UsersRound } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  LoadingRows,
  SectionCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { PARENT_CHILD_PERMISSION_LABELS } from "@/lib/parent-api";
import { useParentPortal } from "@/routes/parent-portal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/parent-portal/children")({
  component: ParentChildrenPage,
});

function ParentChildrenPage() {
  const { childrenList, activeChildId, setActiveChildId, loading } = useParentPortal();

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Family & Permissions"
        title="Linked Children & Guardian Matrix"
        description="Inspect every student actively linked to your guardian profile, co-guardian authorisations (pickup, fee payer, emergency contact), and per-child module permissions."
      />

      {loading ? (
        <LoadingRows rows={3} height={90} />
      ) : childrenList.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="No active children linked"
          description="Contact your campus office to link your guardian account with your student(s)."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {childrenList.map((child) => {
              const st = child.student;
              const isSelected = st.id === activeChildId;
              return (
                <SectionCard
                  key={st.id}
                  title={st.full_name}
                  description={`${child.classLabel} · Admission ${st.admission_no} · Roll #${st.roll_no} · ${child.campus?.name ?? "Campus"}`}
                  className={cn(isSelected && "border-[color:var(--signal)]")}
                  actions={
                    <button
                      type="button"
                      onClick={() => setActiveChildId(st.id)}
                      className={cn(
                        "min-h-[40px] whitespace-nowrap rounded-[10px] border px-3 py-1.5 text-xs font-medium transition",
                        isSelected
                          ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                          : "border-line bg-paper-2 text-foreground hover:border-[color:var(--signal)]",
                      )}
                    >
                      {isSelected ? "Active Child" : "Set Active Child"}
                    </button>
                  }
                >
                  <div className="space-y-4 text-xs">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <div>
                        <div className="text-[color:var(--ink-soft)]">Relationship</div>
                        <div className="mt-0.5 font-semibold capitalize">
                          {child.link.relationship}
                        </div>
                      </div>
                      <div>
                        <div className="text-[color:var(--ink-soft)]">Class Teacher</div>
                        <div className="mt-0.5 font-semibold">{child.classTeacherName}</div>
                      </div>
                      <div>
                        <div className="text-[color:var(--ink-soft)]">Authorisations</div>
                        <div className="mt-0.5 font-semibold">
                          {child.link.is_primary_guardian ? "Primary" : "Co-guardian"}
                          {child.link.is_fee_payer ? " · Fee payer" : ""}
                          {child.link.can_pickup ? " · Pickup" : ""}
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-line pt-3">
                      <div className="mb-2 font-semibold text-foreground">
                        Registered Guardians ({child.coGuardians.length})
                      </div>
                      <div className="space-y-1.5">
                        {child.coGuardians.map(({ guardian, link }) => (
                          <div
                            key={link.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-paper-2/60 px-3 py-2"
                          >
                            <div>
                              <span className="font-semibold text-foreground">
                                {guardian.full_name}
                              </span>{" "}
                              <span className="capitalize text-[color:var(--ink-soft)]">
                                ({link.relationship})
                              </span>
                              <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                                {guardian.phone} · {guardian.email}
                                {link.is_primary_guardian ? " · Primary" : ""}
                                {link.can_pickup ? " · Pickup OK" : ""}
                                {link.is_fee_payer ? " · Fee payer" : ""}
                              </div>
                            </div>
                            <StatusPill status={link.status === "active" ? "approved" : "declined"}>
                              {link.status}
                            </StatusPill>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </SectionCard>
              );
            })}
          </div>

          <SectionCard
            title="Parent-Child Relationship Permissions"
            description="Granular school-configured access matrix enforced across every module per linked guardian-student relationship."
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <thead>
                <tr>
                  <Th>Permission Scope</Th>
                  {childrenList.map((ch) => (
                    <Th key={ch.student.id}>{ch.student.full_name}</Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PARENT_CHILD_PERMISSION_LABELS.map((perm) => (
                  <tr key={perm.key}>
                    <Td>
                      <div className="font-medium text-foreground">{perm.label}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        {perm.description}
                      </div>
                    </Td>
                    {childrenList.map((ch) => {
                      const granted = Boolean(ch.link.permissions[perm.key]);
                      return (
                        <Td key={ch.student.id}>
                          {granted ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3.5 w-3.5" /> Allowed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive">
                              <ShieldOff className="h-3.5 w-3.5" /> Restricted
                            </span>
                          )}
                        </Td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
