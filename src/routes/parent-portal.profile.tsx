import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut, Mail, MapPin, Phone, UserCheck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  GhostButton,
  SectionCard,
  StatCard,
  StatusPill,
} from "@/components/portal/ui-kit";
import { erpRepo } from "@/lib/storage/repository";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/profile")({
  component: ParentProfilePage,
});

function ParentProfilePage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { context, childrenList } = useParentPortal();
  const guardian = context?.guardian ?? null;

  const preferredCampusName = guardian?.preferred_campus_id
    ? (erpRepo.getDatabase().tables.campuses.find((c) => c.id === guardian.preferred_campus_id)
        ?.name ?? guardian.preferred_campus_id)
    : "Across Linked Campuses";

  async function handleSignOut() {
    await signOut();
    void navigate({ to: "/parent" });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Guardian Account"
        title="Parent Profile & Contact Preferences"
        description="Your verified guardian profile maintained by the campus office. Contact Campus Administration via Parent Messages to request contact detail updates."
        actions={
          <GhostButton type="button" onClick={() => void handleSignOut()} className="min-h-[40px]">
            <LogOut className="h-4 w-4" /> Sign Out
          </GhostButton>
        }
      />

      {!guardian ? (
        <EmptyState
          icon={UserCheck}
          title="No guardian record found"
          description="No parent guardian profile is linked to this login account."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 [&>*]:min-w-0">
            <StatCard
              label="Account Status"
              value={guardian.status}
              hint={user?.email ?? guardian.email}
            />
            <StatCard
              label="Linked Children"
              value={childrenList.length}
              hint="Active student links"
            />
            <StatCard
              label="Preferred Campus"
              value={preferredCampusName}
              hint={`Preferred channel: ${guardian.preferred_contact_method}`}
            />
          </div>

          <SectionCard
            title={guardian.full_name}
            description={`Guardian Record ${guardian.id}`}
            actions={
              <StatusPill status={guardian.status === "active" ? "approved" : "declined"}>
                {guardian.status}
              </StatusPill>
            }
          >
            <dl className="grid gap-4 text-xs sm:grid-cols-2">
              <div className="flex items-start gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                <div>
                  <dt className="text-[color:var(--ink-soft)]">Email</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{guardian.email}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                <div>
                  <dt className="text-[color:var(--ink-soft)]">Phone Numbers</dt>
                  <dd className="mono mt-0.5 font-medium text-foreground">
                    {guardian.phone}
                    {guardian.alternate_phone ? ` · Alt: ${guardian.alternate_phone}` : ""}
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                <div>
                  <dt className="text-[color:var(--ink-soft)]">Residential Address</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {guardian.address || "Not provided"}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[color:var(--ink-soft)]">Occupation &amp; Emergency</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {guardian.occupation || "Not specified"} ·{" "}
                  {guardian.emergency_contact ? "Listed as Emergency Contact" : "Standard Contact"}
                </dd>
              </div>
            </dl>
          </SectionCard>
        </>
      )}
    </div>
  );
}
