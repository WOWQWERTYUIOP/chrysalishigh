import React, { useState, useMemo, useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  BookOpen,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  BookmarkCheck,
  MapPin,
  Calendar,
  Layers,
  Filter,
} from "lucide-react";
import { getMyIdentity } from "@/lib/school-api";
import {
  listLibraryBooks,
  getMemberLibraryAccount,
  createLibraryReservation,
} from "@/lib/library-api";
import type { LibraryBookRecord, MemberLibraryAccountView } from "@/lib/storage/types";

export const Route = createFileRoute("/_portal/library")({
  component: StudentLibraryPortal,
});

export function StudentLibraryPortal() {
  const [studentId, setStudentId] = useState<string | null>(null);
  const [campusId, setCampusId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"catalogue" | "my_books" | "reservations" | "fines">(
    "catalogue",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");

  useEffect(() => {
    getMyIdentity().then((identity) => {
      if (identity?.student) {
        setStudentId(identity.student.id);
        setCampusId(identity.student.campus_id);
      }
    });
  }, []);

  const books = useMemo(() => listLibraryBooks(campusId), [campusId]);
  const accountView: MemberLibraryAccountView = useMemo(() => {
    if (!studentId) {
      return {
        membership: null,
        activeIssues: [],
        historyIssues: [],
        reservations: [],
        fines: [],
      };
    }
    return getMemberLibraryAccount(studentId);
  }, [studentId]);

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
      alert("No active library membership found for your student profile.");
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
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[color:var(--signal-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--signal)]">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Library & Knowledge Centre</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            School Library & Catalogue
          </h1>
          <p className="mt-1 text-sm text-[color:var(--ink-soft)]">
            Explore books, check shelf availability, view your current loans and due dates.
          </p>
        </div>

        {accountView.membership && (
          <div className="rounded-[14px] border border-line bg-paper px-4 py-2.5 text-xs shadow-sm">
            <div className="text-[color:var(--ink-soft)]">Borrowing Status</div>
            <div className="font-bold text-foreground">
              {accountView.activeIssues.length} / {accountView.membership.borrowing_limit} books
              borrowed
            </div>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="mt-6 flex overflow-x-auto border-b border-line">
        {[
          { id: "catalogue" as const, label: "Book Catalogue" },
          {
            id: "my_books" as const,
            label: `My Borrowed Books (${accountView.activeIssues.length})`,
          },
          {
            id: "reservations" as const,
            label: `Reservations (${accountView.reservations.length})`,
          },
          {
            id: "fines" as const,
            label: `Dues & Fines (${accountView.fines.filter((f) => f.status === "unpaid").length})`,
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
                No matching books found in the library catalogue.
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
                      {book.available_copies > 0
                        ? "Hold / Reserve Title"
                        : "Join Reservation Queue"}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab Content: My Books */}
      {activeTab === "my_books" && (
        <div className="mt-6 space-y-6">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <div className="border-b border-line bg-paper-2/50 px-4 py-3 text-xs font-bold text-foreground">
              Currently Checked Out Books
            </div>
            <div className="divide-y divide-line">
              {accountView.activeIssues.length === 0 ? (
                <div className="p-8 text-center text-xs text-[color:var(--ink-soft)]">
                  You currently have no borrowed books.
                </div>
              ) : (
                accountView.activeIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="text-sm font-bold text-foreground">
                        {issue.book?.title || "Book Title"}
                      </div>
                      <div className="text-xs text-[color:var(--ink-soft)]">
                        {issue.book?.author} · Accession: {issue.copy?.accession_number}
                      </div>
                      <div className="mt-2 flex items-center gap-4 text-xs">
                        <span className="flex items-center gap-1 text-[color:var(--ink-soft)]">
                          <Calendar className="h-3.5 w-3.5" />
                          Issued: {issue.issue_date}
                        </span>
                        <span
                          className={`flex items-center gap-1 font-semibold ${
                            issue.status === "overdue" ? "text-red-600" : "text-foreground"
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Due: {issue.due_date}
                        </span>
                      </div>
                    </div>

                    <div>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold uppercase ${
                          issue.status === "overdue"
                            ? "bg-red-500/10 text-red-600"
                            : "bg-sky-500/10 text-sky-600"
                        }`}
                      >
                        {issue.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {accountView.historyIssues.length > 0 && (
            <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
              <div className="border-b border-line bg-paper-2/50 px-4 py-3 text-xs font-bold text-foreground">
                Past Borrowing History
              </div>
              <div className="divide-y divide-line text-xs">
                {accountView.historyIssues.map((issue) => (
                  <div key={issue.id} className="flex items-center justify-between p-4">
                    <div>
                      <div className="font-semibold text-foreground">{issue.book?.title}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        Returned on: {issue.return_date}
                      </div>
                    </div>
                    <span className="capitalize text-[color:var(--ink-soft)]">{issue.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Reservations */}
      {activeTab === "reservations" && (
        <div className="mt-6 space-y-4">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <div className="divide-y divide-line text-xs">
              {accountView.reservations.length === 0 ? (
                <div className="p-8 text-center text-[color:var(--ink-soft)]">
                  You have no active reservations.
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

      {/* Tab Content: Fines */}
      {activeTab === "fines" && (
        <div className="mt-6 space-y-4">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <div className="divide-y divide-line text-xs">
              {accountView.fines.length === 0 ? (
                <div className="p-8 text-center text-[color:var(--ink-soft)]">
                  No outstanding fines or past penalties on your account.
                </div>
              ) : (
                accountView.fines.map((fine) => (
                  <div key={fine.id} className="flex items-center justify-between p-4">
                    <div>
                      <div className="font-bold uppercase text-foreground">
                        {fine.fine_type} Fine
                      </div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        Date: {fine.created_at.slice(0, 10)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="mono font-bold text-red-600">₹{fine.amount_inr}</div>
                      <span className="text-[11px] capitalize text-[color:var(--ink-soft)]">
                        {fine.status}
                      </span>
                    </div>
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
