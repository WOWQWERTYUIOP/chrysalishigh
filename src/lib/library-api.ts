import { erpRepo } from "@/lib/storage/repository";
import type {
  LibraryBookRecord,
  LibraryPhysicalCopyRecord,
  LibraryMembershipRecord,
  LibraryBorrowingPolicyRecord,
  LibraryIssueRecord,
  LibraryReservationRecord,
  LibraryFineRecord,
  LibraryInventoryAuditRecord,
  LibraryPhysicalCopyCondition,
  LibraryPhysicalCopyStatus,
  LibraryIssueStatus,
  LibraryReservationStatus,
  LibraryFineStatus,
  AppRole,
} from "@/lib/storage/types";
import { makeUuid } from "@/lib/storage/seed";

export interface LibraryDashboardStats {
  totalTitles: number;
  totalCopies: number;
  availableCopies: number;
  issuedCopies: number;
  overdueCopies: number;
  lostOrDamagedCopies: number;
  activeMembers: number;
  pendingReservations: number;
  outstandingFinesInr: number;
  recentCirculationCount: number;
}

export interface IssueBookInput {
  physicalCopyId: string;
  memberId: string;
  actorUserId: string | null;
  actorName: string;
}

export interface ReturnBookInput {
  issueId: string;
  returnCondition: LibraryPhysicalCopyCondition;
  isLost?: boolean;
  actorUserId: string | null;
  actorName: string;
}

/** Get dashboard statistics for campus or org-wide */
export function getLibraryDashboardStats(campusId?: string | null): LibraryDashboardStats {
  const db = erpRepo.getDatabase();
  const books = db.tables.library_books || [];
  const copies = db.tables.library_physical_copies || [];
  const members = db.tables.library_memberships || [];
  const issues = db.tables.library_issues || [];
  const reservations = db.tables.library_reservations || [];
  const fines = db.tables.library_fines || [];

  const filteredCopies =
    campusId && campusId !== "all" ? copies.filter((c) => c.campus_id === campusId) : copies;

  const filteredBooks =
    campusId && campusId !== "all"
      ? books.filter((b) => b.campus_id === campusId || !b.campus_id)
      : books;

  const filteredMembers =
    campusId && campusId !== "all" ? members.filter((m) => m.campus_id === campusId) : members;

  const filteredIssues = issues.filter((i) => {
    if (i.status !== "active" && i.status !== "overdue") return false;
    if (!campusId || campusId === "all") return true;
    const copy = copies.find((c) => c.id === i.physical_copy_id);
    return copy?.campus_id === campusId;
  });

  const overdueCopiesCount = filteredCopies.filter((c) => c.status === "overdue").length;
  const lostDamagedCount = filteredCopies.filter(
    (c) => c.status === "lost" || c.status === "damaged" || c.status === "written_off",
  ).length;
  const availableCount = filteredCopies.filter((c) => c.status === "available").length;
  const issuedCount = filteredCopies.filter(
    (c) => c.status === "issued" || c.status === "overdue",
  ).length;

  const activeReservations = reservations.filter((r) => r.status === "active");

  const unpaidFinesTotal = fines
    .filter((f) => f.status === "unpaid")
    .reduce((sum, f) => sum + f.amount_inr, 0);

  return {
    totalTitles: filteredBooks.length,
    totalCopies: filteredCopies.length,
    availableCopies: availableCount,
    issuedCopies: issuedCount,
    overdueCopies: overdueCopiesCount,
    lostOrDamagedCopies: lostDamagedCount,
    activeMembers: filteredMembers.filter((m) => m.status === "active").length,
    pendingReservations: activeReservations.length,
    outstandingFinesInr: unpaidFinesTotal,
    recentCirculationCount: issues.length,
  };
}

/** Catalogue Management */
export function listLibraryBooks(campusId?: string | null): LibraryBookRecord[] {
  const db = erpRepo.getDatabase();
  const books = db.tables.library_books || [];
  if (!campusId || campusId === "all") return books;
  return books.filter((b) => !b.campus_id || b.campus_id === campusId);
}

export function saveLibraryBook(
  input: Partial<LibraryBookRecord>,
  actorUserId: string | null,
): LibraryBookRecord {
  let savedBook: LibraryBookRecord = {} as LibraryBookRecord;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    db.tables.library_books = db.tables.library_books || [];

    // Check duplicate ISBN if provided
    if (input.isbn_10 || input.isbn_13) {
      const duplicate = db.tables.library_books.find(
        (b) =>
          b.id !== input.id &&
          ((input.isbn_10 && b.isbn_10 === input.isbn_10) ||
            (input.isbn_13 && b.isbn_13 === input.isbn_13)),
      );
      if (duplicate) {
        throw new Error(`A book with ISBN already exists in catalogue: ${duplicate.title}`);
      }
    }

    if (input.id) {
      const idx = db.tables.library_books.findIndex((b) => b.id === input.id);
      if (idx >= 0) {
        const updated: LibraryBookRecord = {
          ...db.tables.library_books[idx],
          ...input,
          updated_at: now,
        } as LibraryBookRecord;
        db.tables.library_books[idx] = updated;
        savedBook = updated;
        return;
      }
    }

    const newBook: LibraryBookRecord = {
      id: makeUuid(),
      campus_id: input.campus_id || "00000000-0000-4000-8000-000000000001",
      title: input.title || "Untitled Book",
      isbn_10: input.isbn_10 || null,
      isbn_13: input.isbn_13 || null,
      author: input.author || "Unknown Author",
      co_authors: input.co_authors || null,
      publisher: input.publisher || "Standard Publisher",
      publication_year: input.publication_year || new Date().getFullYear(),
      edition: input.edition || "1st",
      language: input.language || "English",
      subject: input.subject || "General",
      category: input.category || "Non-fiction",
      description: input.description || null,
      cover_image_url: input.cover_image_url || null,
      keywords: input.keywords || [],
      shelf_location: input.shelf_location || "Shelf A1",
      rack_number: input.rack_number || "Rack 1",
      academic_relevance: input.academic_relevance || null,
      acquisition_source: input.acquisition_source || "Direct Purchase",
      acquisition_date: input.acquisition_date || now.slice(0, 10),
      purchase_price: input.purchase_price || 350,
      classification_number: input.classification_number || "001.00",
      total_copies: input.total_copies || 1,
      available_copies: input.available_copies || 1,
      created_at: now,
      updated_at: now,
    };

    db.tables.library_books.push(newBook);
    savedBook = newBook;
  });

  return savedBook;
}

export function deleteLibraryBook(bookId: string): void {
  erpRepo.updateDatabase((db) => {
    db.tables.library_books = (db.tables.library_books || []).filter((b) => b.id !== bookId);
  });
}

/** Physical Copy Inventory Management */
export function listPhysicalCopies(
  bookId?: string,
  campusId?: string,
): LibraryPhysicalCopyRecord[] {
  const db = erpRepo.getDatabase();
  let copies = db.tables.library_physical_copies || [];
  if (bookId) {
    copies = copies.filter((c) => c.book_id === bookId);
  }
  if (campusId && campusId !== "all") {
    copies = copies.filter((c) => c.campus_id === campusId);
  }
  return copies;
}

export function registerPhysicalCopy(
  input: Partial<LibraryPhysicalCopyRecord>,
): LibraryPhysicalCopyRecord {
  let createdCopy: LibraryPhysicalCopyRecord = {} as LibraryPhysicalCopyRecord;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    db.tables.library_physical_copies = db.tables.library_physical_copies || [];

    const accessionNumber =
      input.accession_number || `ACC-${Math.floor(100000 + Math.random() * 900000)}`;
    const duplicate = db.tables.library_physical_copies.find(
      (c) => c.accession_number === accessionNumber,
    );
    if (duplicate) {
      throw new Error(`Physical copy accession number ${accessionNumber} already exists.`);
    }

    const newCopy: LibraryPhysicalCopyRecord = {
      id: makeUuid(),
      book_id: input.book_id || "",
      accession_number: accessionNumber,
      campus_id: input.campus_id || "00000000-0000-4000-8000-000000000001",
      library_location: input.library_location || "Main Library",
      shelf: input.shelf || "Shelf 1",
      acquisition_date: input.acquisition_date || now.slice(0, 10),
      purchase_price: input.purchase_price || 350,
      condition: input.condition || "good",
      status: input.status || "available",
      current_borrower_id: null,
      current_issue_id: null,
      notes: input.notes || null,
      created_at: now,
      updated_at: now,
    };

    db.tables.library_physical_copies.push(newCopy);

    const book = (db.tables.library_books || []).find((b) => b.id === newCopy.book_id);
    if (book) {
      const copiesForBook = db.tables.library_physical_copies.filter((c) => c.book_id === book.id);
      book.total_copies = copiesForBook.length;
      book.available_copies = copiesForBook.filter((c) => c.status === "available").length;
      book.updated_at = now;
    }

    createdCopy = newCopy;
  });

  return createdCopy;
}

/** Memberships Management */
export function listLibraryMemberships(campusId?: string): LibraryMembershipRecord[] {
  const db = erpRepo.getDatabase();
  let memberships = db.tables.library_memberships || [];
  if (campusId && campusId !== "all") {
    memberships = memberships.filter((m) => m.campus_id === campusId);
  }
  return memberships;
}

export function registerLibraryMembership(
  input: Partial<LibraryMembershipRecord>,
): LibraryMembershipRecord {
  let createdMember: LibraryMembershipRecord = {} as LibraryMembershipRecord;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    db.tables.library_memberships = db.tables.library_memberships || [];

    if (input.linked_record_id) {
      const existing = db.tables.library_memberships.find(
        (m) => m.linked_record_id === input.linked_record_id,
      );
      if (existing) {
        createdMember = existing;
        return;
      }
    }

    const newMember: LibraryMembershipRecord = {
      id: makeUuid(),
      user_id: input.user_id || null,
      linked_record_id: input.linked_record_id || makeUuid(),
      member_type: input.member_type || "student",
      member_id_str: input.member_id_str || `MEM-${Math.floor(1000 + Math.random() * 9000)}`,
      full_name: input.full_name || "Member Name",
      campus_id: input.campus_id || "00000000-0000-4000-8000-000000000001",
      category: input.category || "Student",
      activation_date: input.activation_date || now.slice(0, 10),
      expiry_date:
        input.expiry_date || new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
      borrowing_limit: input.borrowing_limit || (input.member_type === "teacher" ? 5 : 2),
      status: input.status || "active",
      outstanding_fines: input.outstanding_fines || 0,
      created_at: now,
      updated_at: now,
    };

    db.tables.library_memberships.push(newMember);
    createdMember = newMember;
  });

  return createdMember;
}

/** Circulation: Issue Book */
export function issueLibraryBook(input: IssueBookInput): LibraryIssueRecord {
  let createdIssue: LibraryIssueRecord = {} as LibraryIssueRecord;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    db.tables.library_issues = db.tables.library_issues || [];
    db.tables.library_physical_copies = db.tables.library_physical_copies || [];
    db.tables.library_memberships = db.tables.library_memberships || [];

    const copy = db.tables.library_physical_copies.find((c) => c.id === input.physicalCopyId);
    if (!copy) throw new Error("Physical copy not found.");
    if (copy.status !== "available")
      throw new Error(`Cannot issue copy with status '${copy.status}'.`);

    const member = db.tables.library_memberships.find((m) => m.id === input.memberId);
    if (!member) throw new Error("Library membership not found.");
    if (member.status !== "active") throw new Error("Member account is not active.");

    const activeIssues = db.tables.library_issues.filter(
      (i) => i.member_id === member.id && (i.status === "active" || i.status === "overdue"),
    );
    if (activeIssues.length >= member.borrowing_limit) {
      throw new Error(`Member has reached borrowing limit (${member.borrowing_limit} books).`);
    }

    if (member.outstanding_fines > 100) {
      throw new Error(
        `Member has excessive unpaid fines (₹${member.outstanding_fines}). Please clear dues before issuing.`,
      );
    }

    const dueDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    const newIssue: LibraryIssueRecord = {
      id: makeUuid(),
      physical_copy_id: copy.id,
      book_id: copy.book_id,
      member_id: member.id,
      borrower_name: member.full_name,
      issue_date: now.slice(0, 10),
      due_date: dueDate,
      return_date: null,
      status: "active",
      issued_by_user_id: input.actorUserId,
      issued_by_name: input.actorName,
      initial_condition: copy.condition,
      overdue_days: 0,
      fine_assessed: 0,
      receipt_number: `LIB-ISS-${Math.floor(100000 + Math.random() * 900000)}`,
      created_at: now,
      updated_at: now,
    };

    db.tables.library_issues.push(newIssue);

    copy.status = "issued";
    copy.current_borrower_id = member.id;
    copy.current_issue_id = newIssue.id;
    copy.updated_at = now;

    const book = (db.tables.library_books || []).find((b) => b.id === copy.book_id);
    if (book) {
      const copiesForBook = db.tables.library_physical_copies.filter((c) => c.book_id === book.id);
      book.available_copies = copiesForBook.filter((c) => c.status === "available").length;
      book.updated_at = now;
    }

    createdIssue = newIssue;
  });

  return createdIssue;
}

/** Circulation: Return Book */
export function returnLibraryBook(input: ReturnBookInput): LibraryIssueRecord {
  let updatedIssue: LibraryIssueRecord = {} as LibraryIssueRecord;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    db.tables.library_issues = db.tables.library_issues || [];
    db.tables.library_physical_copies = db.tables.library_physical_copies || [];
    db.tables.library_memberships = db.tables.library_memberships || [];
    db.tables.library_fines = db.tables.library_fines || [];

    const issue = db.tables.library_issues.find((i) => i.id === input.issueId);
    if (!issue) throw new Error("Issue record not found.");
    if (issue.status === "returned") throw new Error("Book is already returned.");

    const copy = db.tables.library_physical_copies.find((c) => c.id === issue.physical_copy_id);
    const member = db.tables.library_memberships.find((m) => m.id === issue.member_id);

    const returnDateStr = now.slice(0, 10);
    const dueDateTime = new Date(issue.due_date).getTime();
    const returnDateTime = new Date(returnDateStr).getTime();
    const diffDays = Math.max(0, Math.floor((returnDateTime - dueDateTime) / 86400000));

    let fineAmount = diffDays * 5;
    if (input.isLost) {
      fineAmount += copy?.purchase_price || 350;
    } else if (input.returnCondition === "damaged" || input.returnCondition === "poor") {
      fineAmount += 150;
    }

    issue.return_date = returnDateStr;
    issue.status = input.isLost ? "lost" : diffDays > 0 ? "overdue" : "returned";
    if (!input.isLost && diffDays === 0) issue.status = "returned";
    issue.returned_by_user_id = input.actorUserId;
    issue.returned_by_name = input.actorName;
    issue.return_condition = input.returnCondition;
    issue.overdue_days = diffDays;
    issue.fine_assessed = fineAmount;
    issue.updated_at = now;

    if (copy) {
      copy.status = input.isLost
        ? "lost"
        : input.returnCondition === "damaged"
          ? "damaged"
          : "available";
      copy.condition = input.returnCondition;
      copy.current_borrower_id = null;
      copy.current_issue_id = null;
      copy.updated_at = now;

      const book = (db.tables.library_books || []).find((b) => b.id === copy.book_id);
      if (book) {
        const copiesForBook = db.tables.library_physical_copies.filter(
          (c) => c.book_id === book.id,
        );
        book.available_copies = copiesForBook.filter((c) => c.status === "available").length;
        book.updated_at = now;
      }
    }

    if (fineAmount > 0 && member) {
      const newFine: LibraryFineRecord = {
        id: makeUuid(),
        issue_id: issue.id,
        member_id: member.id,
        fine_type: input.isLost ? "lost" : diffDays > 0 ? "overdue" : "damage",
        amount_inr: fineAmount,
        status: "unpaid",
        created_at: now,
        updated_at: now,
      };
      db.tables.library_fines.push(newFine);
      member.outstanding_fines += fineAmount;
      member.updated_at = now;
    }

    updatedIssue = issue;
  });

  return updatedIssue;
}

/** Reservations */
export function createLibraryReservation(
  bookId: string,
  memberId: string,
): LibraryReservationRecord {
  let createdRes: LibraryReservationRecord = {} as LibraryReservationRecord;
  const now = new Date().toISOString();

  erpRepo.updateDatabase((db) => {
    db.tables.library_reservations = db.tables.library_reservations || [];

    const existingActive = db.tables.library_reservations.find(
      (r) => r.book_id === bookId && r.member_id === memberId && r.status === "active",
    );
    if (existingActive)
      throw new Error("Member already has an active reservation for this book title.");

    const res: LibraryReservationRecord = {
      id: makeUuid(),
      book_id: bookId,
      member_id: memberId,
      request_date: now.slice(0, 10),
      status: "active",
      created_at: now,
      updated_at: now,
    };

    db.tables.library_reservations.push(res);
    createdRes = res;
  });

  return createdRes;
}

export function listLibraryReservations(campusId?: string): LibraryReservationRecord[] {
  const db = erpRepo.getDatabase();
  return db.tables.library_reservations || [];
}

/** Fines Management */
export function listLibraryFines(): LibraryFineRecord[] {
  const db = erpRepo.getDatabase();
  return db.tables.library_fines || [];
}

export function waiveLibraryFine(
  fineId: string,
  reason: string,
  actorUserId: string,
  actorName: string,
): LibraryFineRecord {
  let updatedFine: LibraryFineRecord = {} as LibraryFineRecord;

  erpRepo.updateDatabase((db) => {
    const fine = (db.tables.library_fines || []).find((f) => f.id === fineId);
    if (!fine) throw new Error("Fine record not found.");
    if (fine.status === "waived") throw new Error("Fine is already waived.");

    const member = (db.tables.library_memberships || []).find((m) => m.id === fine.member_id);
    if (member && fine.status === "unpaid") {
      member.outstanding_fines = Math.max(0, member.outstanding_fines - fine.amount_inr);
      member.updated_at = new Date().toISOString();
    }

    fine.status = "waived";
    fine.waiver_reason = reason;
    fine.authorized_by_user_id = actorUserId;
    fine.authorized_by_name = actorName;
    fine.updated_at = new Date().toISOString();

    updatedFine = fine;
  });

  return updatedFine;
}

/** Member Portal Library Account */
export interface MemberLibraryAccountView {
  membership: LibraryMembershipRecord | null;
  activeIssues: (LibraryIssueRecord & {
    book?: LibraryBookRecord;
    copy?: LibraryPhysicalCopyRecord;
  })[];
  historyIssues: (LibraryIssueRecord & {
    book?: LibraryBookRecord;
    copy?: LibraryPhysicalCopyRecord;
  })[];
  reservations: (LibraryReservationRecord & { book?: LibraryBookRecord })[];
  fines: LibraryFineRecord[];
}

export function getMemberLibraryAccount(linkedRecordId: string): MemberLibraryAccountView {
  const db = erpRepo.getDatabase();
  const members = db.tables.library_memberships || [];
  const books = db.tables.library_books || [];
  const copies = db.tables.library_physical_copies || [];
  const issues = db.tables.library_issues || [];
  const reservations = db.tables.library_reservations || [];
  const fines = db.tables.library_fines || [];

  const membership = members.find((m) => m.linked_record_id === linkedRecordId) || null;
  if (!membership) {
    return {
      membership: null,
      activeIssues: [],
      historyIssues: [],
      reservations: [],
      fines: [],
    };
  }

  const memberIssues = issues.filter((i) => i.member_id === membership.id);
  const enrichedIssues = memberIssues.map((i) => ({
    ...i,
    book: books.find((b) => b.id === i.book_id),
    copy: copies.find((c) => c.id === i.physical_copy_id),
  }));

  const activeIssues = enrichedIssues.filter(
    (i) => i.status === "active" || i.status === "overdue",
  );
  const historyIssues = enrichedIssues.filter(
    (i) => i.status === "returned" || i.status === "lost" || i.status === "damaged",
  );

  const memberReservations = reservations
    .filter((r) => r.member_id === membership.id)
    .map((r) => ({
      ...r,
      book: books.find((b) => b.id === r.book_id),
    }));

  const memberFines = fines.filter((f) => f.member_id === membership.id);

  return {
    membership,
    activeIssues,
    historyIssues,
    reservations: memberReservations,
    fines: memberFines,
  };
}

/** CEO Analytics */
export function computeCeoLibraryAnalytics() {
  const stats = getLibraryDashboardStats();
  const db = erpRepo.getDatabase();
  const fines = db.tables.library_fines || [];
  const totalCollectedFines = fines
    .filter((f) => f.status === "paid")
    .reduce((s, f) => s + f.amount_inr, 0);

  return {
    ...stats,
    totalCollectedFinesInr: totalCollectedFines,
    systemHealth: stats.overdueCopies > 10 ? "Attention Required" : "Optimal",
  };
}
