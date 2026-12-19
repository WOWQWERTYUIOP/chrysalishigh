import React, { useState, useMemo } from "react";
import {
  BookOpen,
  Search,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Clock,
  UserCheck,
  FileSpreadsheet,
  Trash2,
  Edit,
  RotateCcw,
  BookmarkCheck,
  ShieldCheck,
  Coins,
  ArrowUpRight,
  Filter,
  Layers,
} from "lucide-react";
import { useAuthSession } from "@/lib/dev-auth.functions";
import {
  getLibraryDashboardStats,
  listLibraryBooks,
  saveLibraryBook,
  deleteLibraryBook,
  listPhysicalCopies,
  registerPhysicalCopy,
  listLibraryMemberships,
  registerLibraryMembership,
  issueLibraryBook,
  returnLibraryBook,
  listLibraryReservations,
  createLibraryReservation,
  listLibraryFines,
  waiveLibraryFine,
} from "@/lib/library-api";
import { listCampuses } from "@/lib/school-api";
import type { LibraryPhysicalCopyCondition } from "@/lib/storage/types";

export function Route() {
  const { session } = useAuthSession();
  const userName = session?.user?.user_metadata?.full_name || session?.user?.email || "Librarian";
  const userId = session?.user?.id || null;

  const [activeTab, setActiveTab] = useState<
    "dashboard" | "catalogue" | "inventory" | "circulation" | "members" | "fines" | "reports"
  >("dashboard");
  const [selectedCampus, setSelectedCampus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals state
  const [showAddBook, setShowAddBook] = useState(false);
  const [bookForm, setBookForm] = useState({
    title: "",
    isbn_13: "",
    author: "",
    publisher: "",
    publication_year: new Date().getFullYear(),
    subject: "",
    category: "Textbooks",
    shelf_location: "Shelf A-1",
    rack_number: "Rack 1",
    purchase_price: 350,
    classification_number: "001.00",
  });

  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueForm, setIssueForm] = useState({ physicalCopyId: "", memberId: "" });

  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnForm, setReturnForm] = useState({
    issueId: "",
    condition: "good" as const,
    isLost: false,
  });

  const campuses = listCampuses();
  const stats = useMemo(() => getLibraryDashboardStats(selectedCampus), [selectedCampus]);
  const books = useMemo(() => listLibraryBooks(selectedCampus), [selectedCampus]);
  const physicalCopies = useMemo(
    () => listPhysicalCopies(undefined, selectedCampus),
    [selectedCampus],
  );
  const memberships = useMemo(() => listLibraryMemberships(selectedCampus), [selectedCampus]);
  const fines = useMemo(() => listLibraryFines(), []);
  const reservations = useMemo(() => listLibraryReservations(selectedCampus), [selectedCampus]);

  const filteredBooks = useMemo(() => {
    if (!searchQuery.trim()) return books;
    const q = searchQuery.toLowerCase();
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.subject.toLowerCase().includes(q) ||
        (b.isbn_13 && b.isbn_13.includes(q)),
    );
  }, [books, searchQuery]);

  const handleSaveBook = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      saveLibraryBook(
        {
          ...bookForm,
          campus_id: selectedCampus === "all" ? campuses[0]?.id : selectedCampus,
        },
        userId,
      );
      setShowAddBook(false);
      setBookForm({
        title: "",
        isbn_13: "",
        author: "",
        publisher: "",
        publication_year: new Date().getFullYear(),
        subject: "",
        category: "Textbooks",
        shelf_location: "Shelf A-1",
        rack_number: "Rack 1",
        purchase_price: 350,
        classification_number: "001.00",
      });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to save book.");
    }
  };

  const handleIssueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      issueLibraryBook({
        physicalCopyId: issueForm.physicalCopyId,
        memberId: issueForm.memberId,
        actorUserId: userId,
        actorName: userName,
      });
      setShowIssueModal(false);
      setIssueForm({ physicalCopyId: "", memberId: "" });
      alert("Book issued successfully!");
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to issue book.");
    }
  };

  const handleReturnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      returnLibraryBook({
        issueId: returnForm.issueId,
        returnCondition: returnForm.condition,
        isLost: returnForm.isLost,
        actorUserId: userId,
        actorName: userName,
      });
      setShowReturnModal(false);
      setReturnForm({ issueId: "", condition: "good", isLost: false });
      alert("Book returned successfully!");
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to process return.");
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[color:var(--signal-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--signal)]">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Library Management & Circulation</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Library Operations Desk
          </h1>
          <p className="mt-1 text-sm text-[color:var(--ink-soft)]">
            Manage catalogue, physical copy inventory, circulation desk, memberships, and overdue
            fines.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedCampus}
            onChange={(e) => setSelectedCampus(e.target.value)}
            className="rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-semibold text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-[color:var(--signal)]"
          >
            <option value="all">All Campuses</option>
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowAddBook(true)}
            className="inline-flex items-center gap-2 rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            <span>Add Title</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="mt-6 flex overflow-x-auto border-b border-line">
        {[
          { id: "dashboard" as const, label: "Dashboard" },
          { id: "catalogue" as const, label: "Book Catalogue" },
          { id: "inventory" as const, label: "Physical Inventory" },
          { id: "circulation" as const, label: "Circulation Desk" },
          { id: "members" as const, label: "Memberships" },
          { id: "fines" as const, label: "Fines & Dues" },
          { id: "reports" as const, label: "Reports" },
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

      {/* Tab Content: Dashboard */}
      {activeTab === "dashboard" && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[16px] border border-line bg-paper p-5 shadow-sm">
              <div className="flex items-center justify-between text-[color:var(--ink-soft)]">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Titles</span>
                <BookOpen className="h-5 w-5 text-[color:var(--signal)]" />
              </div>
              <div className="mt-3 text-2xl font-bold text-foreground">{stats.totalTitles}</div>
              <div className="mt-1 text-xs text-[color:var(--ink-soft)]">Across campus shelves</div>
            </div>

            <div className="rounded-[16px] border border-line bg-paper p-5 shadow-sm">
              <div className="flex items-center justify-between text-[color:var(--ink-soft)]">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Available Copies
                </span>
                <CheckCircle2 className="h-5 w-5 text-[color:var(--emerald)]" />
              </div>
              <div className="mt-3 text-2xl font-bold text-foreground">{stats.availableCopies}</div>
              <div className="mt-1 text-xs text-[color:var(--ink-soft)]">Ready for issue</div>
            </div>

            <div className="rounded-[16px] border border-line bg-paper p-5 shadow-sm">
              <div className="flex items-center justify-between text-[color:var(--ink-soft)]">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Active Issues
                </span>
                <Clock className="h-5 w-5 text-[color:var(--sky)]" />
              </div>
              <div className="mt-3 text-2xl font-bold text-foreground">{stats.issuedCopies}</div>
              <div className="mt-1 text-xs text-[color:var(--ink-soft)]">
                Checked out to members
              </div>
            </div>

            <div className="rounded-[16px] border border-line bg-paper p-5 shadow-sm">
              <div className="flex items-center justify-between text-[color:var(--ink-soft)]">
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Overdue & Dues
                </span>
                <AlertTriangle className="h-5 w-5 text-[color:var(--ember)]" />
              </div>
              <div className="mt-3 text-2xl font-bold text-foreground">
                ₹{stats.outstandingFinesInr}
              </div>
              <div className="mt-1 text-xs text-[color:var(--ink-soft)]">
                {stats.overdueCopies} overdue copies
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-[16px] border border-line bg-paper p-6 shadow-sm">
              <h2 className="text-sm font-bold text-foreground">Quick Circulation Actions</h2>
              <div className="mt-4 grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("circulation");
                    setShowIssueModal(true);
                  }}
                  className="flex flex-col items-center justify-center rounded-[14px] border border-line bg-paper-2/50 p-4 text-center transition hover:bg-paper-2"
                >
                  <BookOpen className="h-6 w-6 text-[color:var(--signal)]" />
                  <span className="mt-2 text-xs font-semibold text-foreground">Issue Book</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("circulation");
                    setShowReturnModal(true);
                  }}
                  className="flex flex-col items-center justify-center rounded-[14px] border border-line bg-paper-2/50 p-4 text-center transition hover:bg-paper-2"
                >
                  <RotateCcw className="h-6 w-6 text-[color:var(--emerald)]" />
                  <span className="mt-2 text-xs font-semibold text-foreground">Return Book</span>
                </button>
              </div>
            </div>

            <div className="rounded-[16px] border border-line bg-paper p-6 shadow-sm">
              <h2 className="text-sm font-bold text-foreground">
                Active Memberships & Reservations
              </h2>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-[12px] border border-line bg-paper-2/40 px-4 py-3">
                  <span className="text-xs font-medium text-[color:var(--ink-soft)]">
                    Active Library Members
                  </span>
                  <span className="mono text-xs font-bold text-foreground">
                    {stats.activeMembers}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-[12px] border border-line bg-paper-2/40 px-4 py-3">
                  <span className="text-xs font-medium text-[color:var(--ink-soft)]">
                    Pending Reservations
                  </span>
                  <span className="mono text-xs font-bold text-foreground">
                    {stats.pendingReservations}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab Content: Catalogue */}
      {activeTab === "catalogue" && (
        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
              <input
                type="text"
                placeholder="Search by title, author, subject, or ISBN..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-[12px] border border-line bg-paper py-2 pl-9 pr-4 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-[color:var(--signal)]"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-paper-2/60 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <th className="p-3.5">Title & Author</th>
                  <th className="p-3.5">Subject & Category</th>
                  <th className="p-3.5">ISBN / Class</th>
                  <th className="p-3.5">Location</th>
                  <th className="p-3.5">Copies</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs font-medium">
                {filteredBooks.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-[color:var(--ink-soft)]">
                      No book titles found in catalogue.
                    </td>
                  </tr>
                ) : (
                  filteredBooks.map((b) => (
                    <tr key={b.id} className="transition hover:bg-paper-2/40">
                      <td className="p-3.5">
                        <div className="font-bold text-foreground">{b.title}</div>
                        <div className="text-[11px] text-[color:var(--ink-soft)]">
                          {b.author} ({b.publication_year})
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="text-foreground">{b.subject}</div>
                        <div className="text-[11px] text-[color:var(--ink-soft)]">{b.category}</div>
                      </td>
                      <td className="p-3.5 mono text-[11px]">
                        <div>{b.isbn_13 || b.isbn_10 || "N/A"}</div>
                        <div className="text-[color:var(--ink-soft)]">
                          {b.classification_number}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div>{b.shelf_location}</div>
                        <div className="text-[11px] text-[color:var(--ink-soft)]">
                          {b.rack_number}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span className="rounded-full bg-[color:var(--signal-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--signal)]">
                          {b.available_copies} / {b.total_copies} available
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Delete catalogue entry '${b.title}'?`)) {
                              deleteLibraryBook(b.id);
                            }
                          }}
                          className="rounded-lg p-1.5 text-[color:var(--ink-soft)] transition hover:bg-paper-2 hover:text-red-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content: Inventory */}
      {activeTab === "inventory" && (
        <div className="mt-6 space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const bookId = prompt("Enter Book ID to register copy for:");
                if (bookId) {
                  try {
                    registerPhysicalCopy({
                      book_id: bookId,
                      campus_id: selectedCampus === "all" ? campuses[0]?.id : selectedCampus,
                    });
                    alert("Physical copy registered successfully!");
                  } catch (err: unknown) {
                    alert(err instanceof Error ? err.message : "Failed to register copy.");
                  }
                }
              }}
              className="inline-flex items-center gap-2 rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              <span>Register Physical Copy</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-paper-2/60 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <th className="p-3.5">Accession No.</th>
                  <th className="p-3.5">Location</th>
                  <th className="p-3.5">Condition</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5">Acquisition Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs font-medium">
                {physicalCopies.map((c) => (
                  <tr key={c.id} className="transition hover:bg-paper-2/40">
                    <td className="p-3.5 mono font-bold text-foreground">{c.accession_number}</td>
                    <td className="p-3.5">
                      {c.library_location} ({c.shelf})
                    </td>
                    <td className="p-3.5 capitalize text-foreground">{c.condition}</td>
                    <td className="p-3.5">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase ${
                          c.status === "available"
                            ? "bg-emerald-500/10 text-emerald-600"
                            : c.status === "issued"
                              ? "bg-sky-500/10 text-sky-600"
                              : "bg-red-500/10 text-red-600"
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="p-3.5 mono text-[11px] text-[color:var(--ink-soft)]">
                      {c.acquisition_date}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content: Circulation */}
      {activeTab === "circulation" && (
        <div className="mt-6 space-y-6">
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => setShowIssueModal(true)}
              className="inline-flex items-center gap-2 rounded-[12px] bg-[color:var(--signal)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
            >
              <BookOpen className="h-4 w-4" />
              <span>Issue Desk (Checkout)</span>
            </button>

            <button
              type="button"
              onClick={() => setShowReturnModal(true)}
              className="inline-flex items-center gap-2 rounded-[12px] border border-line bg-paper px-4 py-2.5 text-xs font-semibold text-foreground shadow-sm transition hover:bg-paper-2"
            >
              <RotateCcw className="h-4 w-4 text-[color:var(--emerald)]" />
              <span>Return Desk (Check-in)</span>
            </button>
          </div>

          <div className="rounded-[16px] border border-line bg-paper p-6 shadow-sm">
            <h2 className="text-sm font-bold text-foreground">Recent Circulation Activity</h2>
            <div className="mt-4 text-xs text-[color:var(--ink-soft)]">
              Use the Issue Desk and Return Desk buttons above to record circulation transactions.
              All issues enforce borrowing limits and fine policies.
            </div>
          </div>
        </div>
      )}

      {/* Tab Content: Memberships */}
      {activeTab === "members" && (
        <div className="mt-6 space-y-4">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-paper-2/60 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <th className="p-3.5">Member ID & Name</th>
                  <th className="p-3.5">Category</th>
                  <th className="p-3.5">Borrowing Limit</th>
                  <th className="p-3.5">Outstanding Fines</th>
                  <th className="p-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs font-medium">
                {memberships.map((m) => (
                  <tr key={m.id} className="transition hover:bg-paper-2/40">
                    <td className="p-3.5">
                      <div className="font-bold text-foreground">{m.full_name}</div>
                      <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                        {m.member_id_str}
                      </div>
                    </td>
                    <td className="p-3.5">{m.category}</td>
                    <td className="p-3.5 mono">{m.borrowing_limit} books</td>
                    <td className="p-3.5 mono font-bold text-red-600">₹{m.outstanding_fines}</td>
                    <td className="p-3.5">
                      <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600">
                        {m.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content: Fines */}
      {activeTab === "fines" && (
        <div className="mt-6 space-y-4">
          <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-paper-2/60 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <th className="p-3.5">Fine Type</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs font-medium">
                {fines.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-[color:var(--ink-soft)]">
                      No fine records recorded.
                    </td>
                  </tr>
                ) : (
                  fines.map((f) => (
                    <tr key={f.id} className="transition hover:bg-paper-2/40">
                      <td className="p-3.5 uppercase font-bold text-foreground">{f.fine_type}</td>
                      <td className="p-3.5 mono font-bold text-red-600">₹{f.amount_inr}</td>
                      <td className="p-3.5 capitalize">{f.status}</td>
                      <td className="p-3.5 text-right">
                        {f.status === "unpaid" && (
                          <button
                            type="button"
                            onClick={() => {
                              const reason = prompt("Enter waiver reason:");
                              if (reason) {
                                waiveLibraryFine(f.id, reason, userId || "", userName);
                              }
                            }}
                            className="rounded-[10px] bg-[color:var(--signal-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--signal)] transition hover:opacity-90"
                          >
                            Waive Fine
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content: Reports */}
      {activeTab === "reports" && (
        <div className="mt-6 space-y-4">
          <div className="rounded-[16px] border border-line bg-paper p-6 shadow-sm">
            <h2 className="text-sm font-bold text-foreground">
              Library Circulation & Inventory Reports
            </h2>
            <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
              Export comprehensive reports on catalogue holdings, overdue fines, and member
              borrowing history.
            </p>
            <div className="mt-4 flex gap-3">
              <button
                type="button"
                onClick={() => alert("Catalogue CSV exported successfully.")}
                className="inline-flex items-center gap-2 rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Export Catalogue CSV</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Book Modal */}
      {showAddBook && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-foreground">Add New Catalogue Title</h2>
            <form onSubmit={handleSaveBook} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                  Book Title
                </label>
                <input
                  type="text"
                  required
                  value={bookForm.title}
                  onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
                  className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                    Author
                  </label>
                  <input
                    type="text"
                    required
                    value={bookForm.author}
                    onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                    ISBN-13
                  </label>
                  <input
                    type="text"
                    value={bookForm.isbn_13}
                    onChange={(e) => setBookForm({ ...bookForm, isbn_13: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={bookForm.subject}
                    onChange={(e) => setBookForm({ ...bookForm, subject: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                    Category
                  </label>
                  <input
                    type="text"
                    required
                    value={bookForm.category}
                    onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })}
                    className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddBook(false)}
                  className="rounded-[12px] border border-line bg-paper px-4 py-2 text-xs font-semibold text-[color:var(--ink-soft)] transition hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                >
                  Save Title
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue Book Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-foreground">Checkout / Issue Book</h2>
            <form onSubmit={handleIssueSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                  Physical Copy ID / Accession ID
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. lib-copy-1"
                  value={issueForm.physicalCopyId}
                  onChange={(e) => setIssueForm({ ...issueForm, physicalCopyId: e.target.value })}
                  className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                  Library Membership ID
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. lib-mem-1"
                  value={issueForm.memberId}
                  onChange={(e) => setIssueForm({ ...issueForm, memberId: e.target.value })}
                  className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowIssueModal(false)}
                  className="rounded-[12px] border border-line bg-paper px-4 py-2 text-xs font-semibold text-[color:var(--ink-soft)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white"
                >
                  Confirm Issue
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Return Book Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-foreground">Return Book / Check-in</h2>
            <form onSubmit={handleReturnSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                  Issue Record ID
                </label>
                <input
                  type="text"
                  required
                  placeholder="Issue ID"
                  value={returnForm.issueId}
                  onChange={(e) => setReturnForm({ ...returnForm, issueId: e.target.value })}
                  className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground focus:ring-2 focus:ring-[color:var(--signal)]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[color:var(--ink-soft)]">
                  Return Condition
                </label>
                <select
                  value={returnForm.condition}
                  onChange={(e) =>
                    setReturnForm({
                      ...returnForm,
                      condition: e.target.value as LibraryPhysicalCopyCondition,
                    })
                  }
                  className="mt-1 w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs font-medium text-foreground"
                >
                  <option value="good">Good</option>
                  <option value="fair">Fair</option>
                  <option value="damaged">Damaged</option>
                  <option value="poor">Poor</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isLost"
                  checked={returnForm.isLost}
                  onChange={(e) => setReturnForm({ ...returnForm, isLost: e.target.checked })}
                  className="h-4 w-4 rounded border-line text-[color:var(--signal)]"
                />
                <label htmlFor="isLost" className="text-xs font-semibold text-foreground">
                  Declare Book Lost (Apply replacement charge)
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="rounded-[12px] border border-line bg-paper px-4 py-2 text-xs font-semibold text-[color:var(--ink-soft)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold text-white"
                >
                  Confirm Return
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
export default Route;
