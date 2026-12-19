import React, { useState, useMemo, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  BookOpen,
  Search,
  CheckCircle2,
  Clock,
  BookmarkCheck,
  MapPin,
  Calendar,
  Filter,
} from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { getMyIdentity } from "@/lib/school-api";
import {
  listLibraryBooks,
  getMemberLibraryAccount,
  createLibraryReservation,
} from "@/lib/library-api";
import type { LibraryBookRecord, MemberLibraryAccountView } from "@/lib/storage/types";

export const Route = createFileRoute("/teacher-portal/library")({
  component: TeacherLibraryPortal,
});

export function TeacherLibraryPortal() {
  const [staffId, setStaffId] = useState<string | null>(null);
  const [campusId, setCampusId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"catalogue" | "my_loans" | "reservations">(
    "catalogue",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");

  useEffect(() => {
    getMyIdentity().then((identity) => {
      if (identity?.staff) {
        setStaffId(identity.staff.id);
        setCampusId(identity.staff.campus_id);
      }
    });
  }, []);

  const books = useMemo(() => listLibraryBooks(campusId), [campusId]);
  const accountView: MemberLibraryAccountView = useMemo(() => {
    if (!staffId) {
      return {
        membership: null,
        activeIssues: [],
        historyIssues: [],
        reservations: [],
        fines: [],
      };
    }
    return getMemberLibraryAccount(staffId);
  }, [staffId]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    books.forEach((b) => set.add(b.category));
    return Array.from(set);
  }, [books]);

  const filteredBooks = useMemo(() => {
    let result = books;
    if (selectedCategory !== "all") {
      result = result.filter((b) => b.category === selectedCategory);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.subject.toLowerCase().includes(q),
      );
    }
    return result;
  }, [books, selectedCategory, searchQuery]);

  const handleReserve = (book: LibraryBookRecord) => {
    if (!accountView.membership) {
      alert("No active staff library membership found for your account.");
      return;
    }
    try {
      createLibraryReservation(book.id, accountView.membership.id);
      alert(`Reservation requested for '${book.title}'. You will be notified when available.`);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to reserve book.");
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <PortalPageHeader
        eyebrow="Academic Resources & Library"
        title="Faculty Library Catalogue"
        description="Search campus catalogue holdings, check shelf availability, view your borrowed teaching references, and request title reservations."
      />

      {/* Navigation Tabs */}
      <div className="mt-6 flex overflow-x-auto border-b border-line">
        {[
          { id: "catalogue" as const, label: "Library Catalogue" },
          {
            id: "my_loans" as const,
            label: `My Borrowed References (${accountView.activeIssues.length})`,
          },
          {
            id: "reservations" as const,
            label: `Reservations (${accountView.reservations.length})`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`border-b-2 px-4 py-3 text-xs font-semibold transition whitespace-nowrap ${
              activeTab === tab.id
                ? "border-[color:var(--signal)] text-[color:var(--signal)]"
                : "border-transparent text-[color:var(--ink-soft)] hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content: Catalogue */}
      {activeTab === "catalogue" && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
              <input
                type="text"
                placeholder="Search by title, author, or subject..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-[12px] border border-line bg-paper py-2 pl-9 pr-4 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[color:var(--signal)]"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-[color:var(--ink-soft)]" />
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-[color:var(--signal)]"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredBooks.length === 0 ? (
              <div className="col-span-full rounded-[16px] border border-line bg-paper p-8 text-center text-xs text-[color:var(--ink-soft)]">
                No matching titles found in catalogue.
              </div>
            ) : (
              filteredBooks.map((book) => (
                <div
                  key={book.id}
                  className="flex flex-col justify-between rounded-[16px] border border-line bg-paper p-5 shadow-sm transition hover:border-[color:var(--signal)]"
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                      <span>{book.category}</span>
                      <span className="mono font-semibold text-foreground">
                        {book.classification_number}
                      </span>
                    </div>

                    <h3 className="mt-2 text-sm font-bold text-foreground line-clamp-2">
                      {book.title}
                    </h3>
                    <p className="mt-1 text-xs text-[color:var(--ink-soft)]">{book.author}</p>

                    <div className="mt-4 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 text-[color:var(--ink-soft)]">
                        <MapPin className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                        <span>
                          {book.shelf_location} · {book.rack_number}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[color:var(--ink-soft)]">
                        <CheckCircle2
                          className={`h-3.5 w-3.5 ${
                            book.available_copies > 0
                              ? "text-[color:var(--emerald)]"
                              : "text-[color:var(--ember)]"
                          }`}
                        />
                        <span
                          className={
                            book.available_copies > 0 ? "text-foreground font-semibold" : ""
                          }
                        >
                          {book.available_copies} of {book.total_copies} copies available
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => handleReserve(book)}
                      className="w-full rounded-[10px] bg-[color:var(--signal-soft)] py-1.5 text-xs font-semibold text-[color:var(--signal)] transition hover:opacity-90"
                    >
                      {book.available_copies > 0 ? "Reserve for Class" : "Join Reservation Queue"}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab Content: My Loans */}
      {activeTab === "my_loans" && (
        <div className="mt-6 space-y-4">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <div className="divide-y divide-line">
              {accountView.activeIssues.length === 0 ? (
                <div className="p-8 text-center text-xs text-[color:var(--ink-soft)]">
                  You currently have no borrowed books or teaching references.
                </div>
              ) : (
                accountView.activeIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="text-sm font-bold text-foreground">{issue.book?.title}</div>
                      <div className="text-xs text-[color:var(--ink-soft)]">
                        {issue.book?.author} · Accession: {issue.copy?.accession_number}
                      </div>
                      <div className="mt-2 flex items-center gap-4 text-xs">
                        <span className="flex items-center gap-1 text-[color:var(--ink-soft)]">
                          <Calendar className="h-3.5 w-3.5" />
                          Issued: {issue.issue_date}
                        </span>
                        <span className="flex items-center gap-1 font-semibold text-foreground">
                          <Clock className="h-3.5 w-3.5" />
                          Due: {issue.due_date}
                        </span>
                      </div>
                    </div>

                    <div>
                      <span className="rounded-full bg-sky-500/10 px-3 py-1 text-xs font-semibold uppercase text-sky-600">
                        {issue.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab Content: Reservations */}
      {activeTab === "reservations" && (
        <div className="mt-6 space-y-4">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <div className="divide-y divide-line text-xs">
              {accountView.reservations.length === 0 ? (
                <div className="p-8 text-center text-xs text-[color:var(--ink-soft)]">
                  You have no active reference reservations.
                </div>
              ) : (
                accountView.reservations.map((res) => (
                  <div key={res.id} className="flex items-center justify-between p-4">
                    <div>
                      <div className="font-bold text-foreground">{res.book?.title}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        Requested: {res.request_date}
                      </div>
                    </div>
                    <span className="rounded-full bg-[color:var(--signal-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--signal)] capitalize">
                      {res.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default Route;
