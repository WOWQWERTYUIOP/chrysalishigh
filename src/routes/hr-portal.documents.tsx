import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Download, FileCheck2, FileUp, FolderLock, Plus, X } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { fileVault } from "@/lib/storage/file-vault";
import {
  exportDocumentExpiryCsv,
  getDocumentExpiryReport,
  hrQk,
  listEmployeeDocuments,
  saveEmployeeDocument,
  verifyEmployeeDocument,
} from "@/lib/hr-api";

export const Route = createFileRoute("/hr-portal/documents")({
  component: HrDocumentsPage,
});

function HrDocumentsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { selectedBranchId } = useBranchScope();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [expiryFilter, setExpiryFilter] = useState("all");
  const [verifyFilter, setVerifyFilter] = useState("all");

  const [empId, setEmpId] = useState("");
  const [category, setCategory] = useState("Government ID");
  const [title, setTitle] = useState("");
  const [docNo, setDocNo] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [fileRef, setFileRef] = useState<File | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: hrQk.documents(user?.id, selectedBranchId),
    queryFn: () => listEmployeeDocuments({ branchId: selectedBranchId }),
  });

  const expiryReport = getDocumentExpiryReport({ branchId: selectedBranchId });

  const uploadMut = useMutation({
    mutationFn: async () => {
      if (!fileRef) throw new Error("Please select a file to upload.");
      const targetEmp = empId || data?.employees[0]?.id || "";
      const stored = await fileVault.saveFile(fileRef, "hr-employee-docs");
      return saveEmployeeDocument({
        employee_id: targetEmp,
        category,
        title,
        document_no: docNo || null,
        issued_on: issuedOn || null,
        expiry_date: expiryDate || null,
        file: stored,
      });
    },
    onSuccess: () => {
      toast.success("Document uploaded to HR Vault.");
      setUploadOpen(false);
      setTitle("");
      setDocNo("");
      setFileRef(null);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const verifyMut = useMutation({
    mutationFn: (vars: {
      documentId: string;
      decision: "verified" | "rejected";
      reason?: string;
    }) => verifyEmployeeDocument(vars),
    onSuccess: (_d, vars) => {
      toast.success(`Document ${vars.decision}.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = useMemo(() => {
    return expiryReport.rows.filter((d) => {
      if (expiryFilter !== "all" && d.expiryState !== expiryFilter) return false;
      if (verifyFilter !== "all" && d.verification_status !== verifyFilter) return false;
      return true;
    });
  }, [expiryReport.rows, expiryFilter, verifyFilter]);

  function downloadCsv() {
    const out = exportDocumentExpiryCsv(expiryReport);
    const blob = new Blob([out.csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = out.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Document expiry compliance CSV downloaded.");
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="HR Document Vault"
        title="Employee Documents, Verification & Expiry Alerts"
        description="Centralized IndexedDB vault for appointment letters, police/background verification, teaching credentials, and transport licences."
        actions={
          <div className="flex flex-wrap gap-2">
            <GhostButton type="button" onClick={downloadCsv}>
              <Download className="h-4 w-4" /> Expiry CSV
            </GhostButton>
            <PrimaryButton type="button" onClick={() => setUploadOpen((o) => !o)}>
              <Plus className="h-4 w-4" /> Upload Document
            </PrimaryButton>
          </div>
        }
      />

      {uploadOpen && (
        <SectionCard className="mb-6" title="Upload Staff Document">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              uploadMut.mutate();
            }}
          >
            <Field label="Employee" required>
              <Select
                value={empId || data?.employees[0]?.id || ""}
                onChange={(e) => setEmpId(e.target.value)}
              >
                {(data?.employees ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.employee_no})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Document Category">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {(
                  data?.config?.document_categories ?? [
                    "Government ID",
                    "Driving Licence",
                    "Medical Fitness",
                    "Police Verification",
                  ]
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Document Title" required>
              <TextInput
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Heavy Transport Licence"
              />
            </Field>
            <Field label="Document Reference No">
              <TextInput
                value={docNo}
                onChange={(e) => setDocNo(e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <Field label="Issued Date">
              <TextInput
                type="date"
                value={issuedOn}
                onChange={(e) => setIssuedOn(e.target.value)}
              />
            </Field>
            <Field label="Expiry Date (If Applicable)">
              <TextInput
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </Field>
            <Field label="File (PDF/Image/DOCX)" required className="sm:col-span-2">
              <label className="inline-flex w-full cursor-pointer items-center gap-2 rounded-[12px] border border-line bg-paper-2 px-3 py-2 text-xs font-medium">
                <FileUp className="h-4 w-4 text-[color:var(--signal)]" />
                <span className="truncate">{fileRef ? fileRef.name : "Choose document file…"}</span>
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => setFileRef(e.target.files?.[0] ?? null)}
                />
              </label>
            </Field>
            <div className="flex items-end gap-2">
              <PrimaryButton type="submit" loading={uploadMut.isPending}>
                Upload
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setUploadOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={FolderLock}
          label="Expired Documents"
          value={expiryReport.expiredCount}
          hint="Immediate renewal required"
          tone={expiryReport.expiredCount > 0 ? "danger" : "muted"}
        />
        <StatCard
          icon={FolderLock}
          label="Expiring Within 45 Days"
          value={expiryReport.expiringSoonCount}
          hint="Proactive renewal alerts"
          tone={expiryReport.expiringSoonCount > 0 ? "ember" : "muted"}
        />
        <StatCard
          icon={FileCheck2}
          label="Pending Verification"
          value={expiryReport.pendingVerificationCount}
          hint={`${expiryReport.verifiedCount} verified`}
          tone="signal"
        />
      </div>

      <div className="mb-4 flex flex-wrap gap-3">
        <Select
          value={expiryFilter}
          onChange={(e) => setExpiryFilter(e.target.value)}
          className="sm:w-48"
        >
          <option value="all">All Expiry States</option>
          <option value="expired">Expired</option>
          <option value="expiring_soon">Expiring Within 45d</option>
          <option value="valid">Valid</option>
          <option value="no_expiry">No Expiry</option>
        </Select>
        <Select
          value={verifyFilter}
          onChange={(e) => setVerifyFilter(e.target.value)}
          className="sm:w-48"
        >
          <option value="all">All Verification States</option>
          <option value="pending">Pending Verification</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
        </Select>
      </div>

      {isLoading ? (
        <LoadingRows rows={5} height={58} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching documents"
          description="Upload staff credentials or clear filters."
        />
      ) : (
        <SectionCard bodyClassName="p-0 sm:p-0">
          <TableWrap>
            <table className="w-full min-w-[780px] border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th>Document & Category</Th>
                  <Th>Expiry</Th>
                  <Th>Verification</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((doc) => (
                  <tr key={doc.id}>
                    <Td>
                      <div className="font-semibold">{doc.employeeName}</div>
                      <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                        {doc.employeeNo}
                      </div>
                    </Td>
                    <Td>
                      <div className="text-xs font-medium">{doc.title}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        {doc.category} {doc.document_no ? `· #${doc.document_no}` : ""}
                      </div>
                    </Td>
                    <Td>
                      <div className="mono text-xs">{doc.expiry_date ?? "None"}</div>
                      <StatusPill
                        status={
                          doc.expiryState === "expired"
                            ? "absent"
                            : doc.expiryState === "expiring_soon"
                              ? "pending"
                              : "approved"
                        }
                      >
                        {doc.expiryState.replace(/_/g, " ")}
                      </StatusPill>
                    </Td>
                    <Td>
                      <StatusPill
                        status={
                          doc.verification_status === "verified"
                            ? "approved"
                            : doc.verification_status === "rejected"
                              ? "declined"
                              : "pending"
                        }
                      >
                        {doc.verification_status}
                      </StatusPill>
                      {doc.verified_by && (
                        <div className="mt-0.5 text-[10px] text-[color:var(--ink-soft)]">
                          by {doc.verified_by}
                        </div>
                      )}
                    </Td>
                    <Td className="text-right">
                      <div className="inline-flex gap-1.5">
                        <GhostButton
                          type="button"
                          className="px-2.5 py-1 text-xs"
                          onClick={async () => {
                            const ok = await fileVault.downloadFile(doc.file);
                            if (!ok) toast.error("File blob not found in local vault.");
                          }}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </GhostButton>
                        {doc.verification_status !== "verified" && (
                          <PrimaryButton
                            type="button"
                            className="px-2.5 py-1 text-xs"
                            onClick={() =>
                              verifyMut.mutate({ documentId: doc.id, decision: "verified" })
                            }
                          >
                            <Check className="h-3.5 w-3.5" /> Verify
                          </PrimaryButton>
                        )}
                        {doc.verification_status !== "rejected" && (
                          <GhostButton
                            type="button"
                            className="px-2.5 py-1 text-xs text-destructive"
                            onClick={() =>
                              verifyMut.mutate({
                                documentId: doc.id,
                                decision: "rejected",
                                reason: "Incomplete scan or expired proof",
                              })
                            }
                          >
                            <X className="h-3.5 w-3.5" /> Reject
                          </GhostButton>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </SectionCard>
      )}
    </div>
  );
}
