import { describe, it, expect, beforeEach } from "vitest";
import { erpRepo, migrateDatabase } from "@/lib/storage/repository";
import { createSeedDatabase, CAMPUS_VARTHUR_ID, STUDENT_DEMO_ROW_ID } from "@/lib/storage/seed";
import {
  listLibraryBooks,
  saveLibraryBook,
  deleteLibraryBook,
  listPhysicalCopies,
  registerPhysicalCopy,
  listLibraryMemberships,
  registerLibraryMembership,
  issueLibraryBook,
  returnLibraryBook,
  createLibraryReservation,
  listLibraryFines,
  waiveLibraryFine,
  getLibraryDashboardStats,
  getMemberLibraryAccount,
} from "@/lib/library-api";

describe("Chrysalis Connect Library Management System (Schema v13)", () => {
  beforeEach(() => {
    erpRepo.resetDemoDatabase();
  });

  it("migrates v12 store to v13 with seed library tables intact", () => {
    const fresh = createSeedDatabase();
    const migrated = migrateDatabase({ ...fresh, schemaVersion: 12 });
    expect(migrated.schemaVersion).toBeGreaterThanOrEqual(13);
    expect(migrated.tables.library_books).toBeDefined();
    expect(migrated.tables.library_books.length).toBeGreaterThan(0);
    expect(migrated.tables.library_physical_copies.length).toBeGreaterThan(0);
  });

  it("creates book catalogue and prevents duplicate ISBN entries", () => {
    const booksBefore = listLibraryBooks();
    const newBook = saveLibraryBook(
      {
        title: "Advanced Mathematics",
        isbn_13: "978-0131103627",
        author: "R. D. Sharma",
        publisher: "Dhanpat Rai",
        publication_year: 2023,
        subject: "Mathematics",
        category: "Textbooks",
        shelf_location: "Shelf M-1",
        rack_number: "Rack 2",
        purchase_price: 600,
        classification_number: "510 SHA",
      },
      "admin-1",
    );

    expect(newBook.id).toBeDefined();
    expect(listLibraryBooks().length).toBe(booksBefore.length + 1);

    // Attempt duplicate ISBN
    expect(() =>
      saveLibraryBook(
        {
          title: "Another Math Book",
          isbn_13: "978-0131103627",
          author: "Different Author",
        },
        "admin-1",
      ),
    ).toThrow(/already exists/i);
  });

  it("registers physical copies and tracks accession numbers", () => {
    const books = listLibraryBooks();
    const book = books[0];
    const copiesBefore = listPhysicalCopies(book.id);

    const copy = registerPhysicalCopy({
      book_id: book.id,
      accession_number: "ACC-999999",
      campus_id: CAMPUS_VARTHUR_ID,
    });

    expect(copy.accession_number).toBe("ACC-999999");
    expect(listPhysicalCopies(book.id).length).toBe(copiesBefore.length + 1);
  });

  it("manages memberships, issues and returns with overdue fine calculation", () => {
    const books = listLibraryBooks();
    const book = books[0];
    const copies = listPhysicalCopies(book.id);
    const availableCopy = copies.find((c) => c.status === "available");
    expect(availableCopy).toBeDefined();

    const members = listLibraryMemberships();
    const studentMember = members.find((m) => m.linked_record_id === STUDENT_DEMO_ROW_ID);
    expect(studentMember).toBeDefined();

    // Issue Book
    const issue = issueLibraryBook({
      physicalCopyId: availableCopy!.id,
      memberId: studentMember!.id,
      actorUserId: "admin-1",
      actorName: "Librarian Admin",
    });

    expect(issue.status).toBe("active");
    expect(issue.borrower_name).toBe(studentMember!.full_name);

    // Return Book (Normal return)
    const returnedIssue = returnLibraryBook({
      issueId: issue.id,
      returnCondition: "good",
      actorUserId: "admin-1",
      actorName: "Librarian Admin",
    });

    expect(returnedIssue.status).toBe("returned");
    expect(returnedIssue.fine_assessed).toBe(0);
  });

  it("calculates overdue fines and allows fine waiver", () => {
    const books = listLibraryBooks();
    const book = books[0];
    const copies = listPhysicalCopies(book.id);
    const copy = copies.find((c) => c.status === "available")!;
    const member = listLibraryMemberships()[0];

    const issue = issueLibraryBook({
      physicalCopyId: copy.id,
      memberId: member.id,
      actorUserId: "admin-1",
      actorName: "Librarian",
    });

    // Backdate due date to simulate overdue
    erpRepo.updateDatabase((db) => {
      const issRecord = db.tables.library_issues.find((i) => i.id === issue.id)!;
      issRecord.due_date = "2026-01-01"; // past date
    });

    const returned = returnLibraryBook({
      issueId: issue.id,
      returnCondition: "good",
      actorUserId: "admin-1",
      actorName: "Librarian",
    });

    expect(returned.fine_assessed).toBeGreaterThan(0);
    const fines = listLibraryFines();
    expect(fines.length).toBeGreaterThan(0);

    const fine = fines[0];
    expect(fine.status).toBe("unpaid");

    const waived = waiveLibraryFine(fine.id, "Principal concession approval", "admin-1", "Admin");
    expect(waived.status).toBe("waived");
  });

  it("computes dashboard statistics correctly", () => {
    const stats = getLibraryDashboardStats(CAMPUS_VARTHUR_ID);
    expect(stats.totalTitles).toBeGreaterThan(0);
    expect(stats.totalCopies).toBeGreaterThan(0);
    expect(stats.availableCopies).toBeGreaterThan(0);
  });

  it("enforces borrowing limits and prevents checkout beyond limit", () => {
    const books = listLibraryBooks();
    const copies = listPhysicalCopies();
    const availableCopies = copies.filter((c) => c.status === "available");
    const members = listLibraryMemberships();
    const studentMember = members.find((m) => m.linked_record_id === STUDENT_DEMO_ROW_ID)!;

    // Student has limit of 2
    issueLibraryBook({
      physicalCopyId: availableCopies[0].id,
      memberId: studentMember.id,
      actorUserId: "admin-1",
      actorName: "Librarian",
    });

    issueLibraryBook({
      physicalCopyId: availableCopies[1].id,
      memberId: studentMember.id,
      actorUserId: "admin-1",
      actorName: "Librarian",
    });

    // 3rd issue should fail
    expect(() =>
      issueLibraryBook({
        physicalCopyId: availableCopies[2]?.id || "non-existent",
        memberId: studentMember.id,
        actorUserId: "admin-1",
        actorName: "Librarian",
      }),
    ).toThrow(/borrowing limit/i);
  });

  it("handles reservations and prevents duplicate active holds", () => {
    const books = listLibraryBooks();
    const book = books[0];
    const member = listLibraryMemberships()[0];

    const res = createLibraryReservation(book.id, member.id);
    expect(res.status).toBe("active");

    expect(() => createLibraryReservation(book.id, member.id)).toThrow(
      /already has an active reservation/i,
    );
  });

  it("retrieves member library account for student and parent portal isolation", () => {
    const account = getMemberLibraryAccount(STUDENT_DEMO_ROW_ID);
    expect(account.membership).toBeDefined();
    expect(account.membership?.linked_record_id).toBe(STUDENT_DEMO_ROW_ID);
    expect(Array.isArray(account.activeIssues)).toBe(true);
    expect(Array.isArray(account.reservations)).toBe(true);
    expect(Array.isArray(account.fines)).toBe(true);
  });
});
