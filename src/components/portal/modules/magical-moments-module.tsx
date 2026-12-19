import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Images, Pencil, Plus, Search, Sparkles, Trash2, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  approveGalleryAlbum,
  approveMagicalMoment,
  deleteGalleryAlbum,
  deleteMagicalMoment,
  getStudentsInClasses,
  listCalendarEvents,
  listGalleryAlbums,
  listMagicalMoments,
  listScopedClassesWithStats,
  saveGalleryAlbum,
  saveMagicalMoment,
  stQk,
} from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type { GalleryAlbum, MagicalMoment } from "@/lib/storage/types";
import { FilePicker, type ExtendedAttachment } from "@/components/portal/file-picker";
import { GalleryMediaImage } from "@/components/portal/gallery-media-image";
import {
  AttachmentList,
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

const CATEGORIES: MagicalMoment["category"][] = [
  "Academic",
  "Sports",
  "Arts & Culture",
  "Leadership",
  "Kindness",
  "STEM",
];

const ALBUM_CATEGORIES: GalleryAlbum["category"][] = [
  "Events",
  "Sports",
  "Academics",
  "Arts & Culture",
  "Celebrations",
  "Campus Life",
];

export function MagicalMomentsModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"moments" | "albums">("moments");
  const defaultBranchId = profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
  const [branchFilter, setBranchFilter] = useState<string>(
    accessibleBranches.length > 1 ? "all" : defaultBranchId,
  );
  const activeBranchFilter =
    accessibleBranches.length > 1
      ? branchFilter === "all"
        ? undefined
        : branchFilter
      : defaultBranchId || undefined;

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "moments"] });
      void qc.invalidateQueries({ queryKey: ["st", "gallery"] });
    });
  }, [qc]);

  const classes = useMemo(
    () =>
      listScopedClassesWithStats({
        userId: user?.id,
        roles,
        branchId: activeBranchFilter,
      }),
    [user?.id, roles, activeBranchFilter],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const calendarEvents = useMemo(
    () =>
      listCalendarEvents({
        userId: user?.id,
        branchId: activeBranchFilter,
        includeDrafts: false,
      }),
    [user?.id, activeBranchFilter],
  );
  const eventMap = useMemo(() => new Map(calendarEvents.map((e) => [e.id, e])), [calendarEvents]);

  // Magical Moment state
  const [filterClass, setFilterClass] = useState("");
  const [momentStatusFilter, setMomentStatusFilter] = useState<string>("all");
  const [momentSearch, setMomentSearch] = useState("");
  const [momentModalOpen, setMomentModalOpen] = useState(false);
  const [editingMomentId, setEditingMomentId] = useState<string | undefined>(undefined);
  const [classId, setClassId] = useState(
    () => (classes.find((c) => c.studentCount > 0) ?? classes[0])?.id ?? "",
  );
  const [studentId, setStudentId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<MagicalMoment["category"]>("Academic");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [privacyScope, setPrivacyScope] =
    useState<MagicalMoment["privacy_scope"]>("teachers_and_parents");
  const [momentStatus, setMomentStatus] =
    useState<NonNullable<MagicalMoment["status"]>>("published");
  const [momentEventId, setMomentEventId] = useState("");
  const [media, setMedia] = useState<ExtendedAttachment[]>([]);

  // Gallery Album state
  const [albumCategoryFilter, setAlbumCategoryFilter] = useState<string>("all");
  const [albumStatusFilter, setAlbumStatusFilter] = useState<string>("all");
  const [albumSearch, setAlbumSearch] = useState("");
  const [albumModalOpen, setAlbumModalOpen] = useState(false);
  const [editingAlbumId, setEditingAlbumId] = useState<string | undefined>(undefined);
  const [albumBranchId, setAlbumBranchId] = useState(defaultBranchId);
  const [albumTitle, setAlbumTitle] = useState("");
  const [albumDescription, setAlbumDescription] = useState("");
  const [albumDate, setAlbumDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [albumCategory, setAlbumCategory] = useState<GalleryAlbum["category"]>("Events");
  const [albumPrivacy, setAlbumPrivacy] = useState<GalleryAlbum["privacy_scope"]>("school_wide");
  const [albumStatus, setAlbumStatus] = useState<GalleryAlbum["status"]>("published");
  const [albumClassIds, setAlbumClassIds] = useState<string[]>([]);
  const [albumEventId, setAlbumEventId] = useState("");
  const [albumMedia, setAlbumMedia] = useState<ExtendedAttachment[]>([]);

  const classStudents = useMemo(
    () =>
      classId
        ? getStudentsInClasses([classId], { userId: user?.id, roles, activeOnly: true }).sort(
            (a, b) => a.roll_no - b.roll_no,
          )
        : [],
    [classId, user?.id, roles],
  );
  const studentMap = useMemo(
    () =>
      new Map(
        getStudentsInClasses(
          classes.map((c) => c.id),
          { userId: user?.id, roles },
        ).map((s) => [s.id, s]),
      ),
    [classes, user?.id, roles],
  );

  const momentsQ = useQuery({
    queryKey: [...stQk.moments(filterClass || undefined), activeBranchFilter ?? "all", user?.id],
    queryFn: () => listMagicalMoments(filterClass || undefined, { userId: user?.id, roles }),
  });

  const albumsQ = useQuery({
    queryKey: [...stQk.gallery(activeBranchFilter ?? "all"), user?.id],
    queryFn: () =>
      listGalleryAlbums({
        branchId: activeBranchFilter,
        includeDrafts: true,
        actorCtx: { userId: user?.id, roles },
      }),
  });

  const resetMomentForm = () => {
    setEditingMomentId(undefined);
    setClassId((classes.find((c) => c.studentCount > 0) ?? classes[0])?.id ?? "");
    setStudentId("");
    setDate(new Date().toISOString().slice(0, 10));
    setCategory("Academic");
    setTitle("");
    setDescription("");
    setPrivacyScope("teachers_and_parents");
    setMomentStatus("published");
    setMomentEventId("");
    setMedia([]);
  };

  const openEditMoment = (m: MagicalMoment) => {
    setEditingMomentId(m.id);
    setClassId(m.class_id);
    setStudentId(m.student_id);
    setDate(m.date);
    setCategory(m.category);
    setTitle(m.title);
    setDescription(m.description);
    setPrivacyScope(m.privacy_scope);
    setMomentStatus(m.status ?? "published");
    setMomentEventId(m.calendar_event_id ?? "");
    setMedia(m.media ?? []);
    setMomentModalOpen(true);
  };

  const resetAlbumForm = () => {
    setEditingAlbumId(undefined);
    setAlbumBranchId(activeBranchFilter ?? defaultBranchId);
    setAlbumTitle("");
    setAlbumDescription("");
    setAlbumDate(new Date().toISOString().slice(0, 10));
    setAlbumCategory("Events");
    setAlbumPrivacy("school_wide");
    setAlbumStatus("published");
    setAlbumClassIds([]);
    setAlbumEventId("");
    setAlbumMedia([]);
  };

  const openEditAlbum = (album: GalleryAlbum) => {
    setEditingAlbumId(album.id);
    setAlbumBranchId(album.branch_id);
    setAlbumTitle(album.title);
    setAlbumDescription(album.description);
    setAlbumDate(album.event_date);
    setAlbumCategory(album.category);
    setAlbumPrivacy(album.privacy_scope);
    setAlbumStatus(album.status);
    setAlbumClassIds(album.class_ids ?? []);
    setAlbumEventId(album.calendar_event_id ?? "");
    setAlbumMedia(album.media ?? []);
    setAlbumModalOpen(true);
  };

  const saveMomentMut = useMutation({
    mutationFn: async () => {
      const targetStudent = studentId || classStudents[0]?.id;
      if (!classId || !targetStudent) throw new Error("Select a class and student.");
      if (!title.trim()) throw new Error("Title is required.");
      const resolvedBranchId =
        classMap.get(classId)?.campus_id ?? profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
      if (!resolvedBranchId) throw new Error("No authorized branch resolved for this class.");
      return saveMagicalMoment(
        {
          id: editingMomentId,
          branch_id: resolvedBranchId,
          academic_year: "2026-27",
          class_id: classId,
          student_id: targetStudent,
          date,
          title: title.trim(),
          category,
          description: description.trim(),
          media,
          privacy_scope: privacyScope,
          status: momentStatus,
          calendar_event_id: momentEventId || null,
          teacher_id: user?.id ?? null,
          teacher_name: profile?.full_name ?? "Teacher",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success(
        momentStatus === "published"
          ? "Magical Moment published"
          : `Magical Moment saved as ${momentStatus.replace(/_/g, " ")}`,
      );
      setMomentModalOpen(false);
      resetMomentForm();
      void qc.invalidateQueries({ queryKey: ["st", "moments"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveAlbumMut = useMutation({
    mutationFn: async () => {
      if (!albumTitle.trim()) throw new Error("Album title is required.");
      const resolvedBranchId =
        albumBranchId ||
        activeBranchFilter ||
        profile?.campus_id ||
        classes[0]?.campus_id ||
        accessibleBranches[0]?.id ||
        "";
      if (!resolvedBranchId) throw new Error("No authorized branch resolved for gallery album.");
      return saveGalleryAlbum(
        {
          id: editingAlbumId,
          branch_id: resolvedBranchId,
          academic_year: "2026-27",
          title: albumTitle.trim(),
          description: albumDescription.trim(),
          event_date: albumDate,
          category: albumCategory,
          class_ids: albumPrivacy === "class_only" ? albumClassIds : [],
          privacy_scope: albumPrivacy,
          status: albumStatus,
          calendar_event_id: albumEventId || null,
          cover_media: albumMedia[0] ?? null,
          media: albumMedia,
          created_by: user?.id ?? null,
          created_by_name: profile?.full_name ?? "Staff",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success(editingAlbumId ? "Gallery album updated" : "Gallery album saved");
      setAlbumModalOpen(false);
      resetAlbumForm();
      void qc.invalidateQueries({ queryKey: ["st", "gallery"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const moments = useMemo(() => {
    const q = momentSearch.trim().toLowerCase();
    return (momentsQ.data ?? [])
      .filter((m) => classMap.has(m.class_id))
      .filter((m) =>
        momentStatusFilter === "all" ? true : (m.status ?? "published") === momentStatusFilter,
      )
      .filter((m) => {
        if (!q) return true;
        const st = studentMap.get(m.student_id);
        return (
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          (st?.full_name.toLowerCase().includes(q) ?? false)
        );
      });
  }, [momentsQ.data, classMap, momentStatusFilter, momentSearch, studentMap]);

  const albums = useMemo(() => {
    const q = albumSearch.trim().toLowerCase();
    return (albumsQ.data ?? [])
      .filter((a) => (albumCategoryFilter === "all" ? true : a.category === albumCategoryFilter))
      .filter((a) => (albumStatusFilter === "all" ? true : a.status === albumStatusFilter))
      .filter((a) =>
        !q
          ? true
          : a.title.toLowerCase().includes(q) ||
            a.description.toLowerCase().includes(q) ||
            a.category.toLowerCase().includes(q),
      );
  }, [albumsQ.data, albumCategoryFilter, albumStatusFilter, albumSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("moments")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2 text-sm font-semibold transition",
              tab === "moments"
                ? "bg-[color:var(--signal)] text-white"
                : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
            )}
          >
            <Sparkles className="h-4 w-4" /> Magical Moments ({moments.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("albums")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2 text-sm font-semibold transition",
              tab === "albums"
                ? "bg-[color:var(--signal)] text-white"
                : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
            )}
          >
            <Images className="h-4 w-4" /> School Gallery Albums ({(albumsQ.data ?? []).length})
          </button>
        </div>

        {tab === "moments" ? (
          <div className="flex flex-wrap items-center gap-2">
            {accessibleBranches.length > 1 && (
              <Select
                aria-label="Filter moments by branch"
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setFilterClass("");
                }}
                className="w-44"
              >
                <option value="all">All Authorized Branches</option>
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[color:var(--ink-soft)]" />
              <TextInput
                value={momentSearch}
                onChange={(e) => setMomentSearch(e.target.value)}
                placeholder="Search moments..."
                className="w-44 pl-9"
              />
            </div>
            <Select
              aria-label="Filter moments by status"
              value={momentStatusFilter}
              onChange={(e) => setMomentStatusFilter(e.target.value)}
              className="w-40"
            >
              <option value="all">All Statuses</option>
              <option value="published">Published</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="draft">Draft</option>
            </Select>
            <Select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="w-48"
            >
              <option value="">All My Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
            <PrimaryButton
              type="button"
              onClick={() => {
                resetMomentForm();
                setMomentModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Post Magical Moment
            </PrimaryButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {accessibleBranches.length > 1 && (
              <Select
                aria-label="Filter gallery by branch"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="w-44"
              >
                <option value="all">All Authorized Branches</option>
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[color:var(--ink-soft)]" />
              <TextInput
                value={albumSearch}
                onChange={(e) => setAlbumSearch(e.target.value)}
                placeholder="Search albums..."
                className="w-44 pl-9"
              />
            </div>
            <Select
              aria-label="Filter albums by status"
              value={albumStatusFilter}
              onChange={(e) => setAlbumStatusFilter(e.target.value)}
              className="w-40"
            >
              <option value="all">All Statuses</option>
              <option value="published">Published</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="draft">Draft</option>
            </Select>
            <Select
              value={albumCategoryFilter}
              onChange={(e) => setAlbumCategoryFilter(e.target.value)}
              className="w-44"
            >
              <option value="all">All Categories</option>
              {ALBUM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <PrimaryButton
              type="button"
              onClick={() => {
                resetAlbumForm();
                setAlbumModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> New Gallery Album
            </PrimaryButton>
          </div>
        )}
      </div>

      {tab === "moments" ? (
        moments.length === 0 ? (
          <SectionCard>
            <div className="py-12 text-center text-sm text-[color:var(--ink-soft)]">
              <Sparkles className="mx-auto mb-2 h-6 w-6 opacity-60" />
              No Magical Moments posted yet. Celebrate student breakthroughs and achievements here.
            </div>
          </SectionCard>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {moments.map((m) => {
              const cls = classMap.get(m.class_id);
              const st = studentMap.get(m.student_id);
              const effStatus = m.status ?? "published";
              const linkedEvent = m.calendar_event_id ? eventMap.get(m.calendar_event_id) : null;
              return (
                <SectionCard
                  key={m.id}
                  title={m.title}
                  description={`${st?.full_name ?? "Student"} (${cls?.label ?? "Class"}) · ${m.date}`}
                  actions={
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusPill
                        status={
                          effStatus === "published"
                            ? "published"
                            : effStatus === "pending_approval"
                              ? "pending"
                              : "draft"
                        }
                      >
                        {effStatus === "published" ? m.category : effStatus.replace(/_/g, " ")}
                      </StatusPill>
                      {effStatus !== "published" && (
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              approveMagicalMoment(m.id, profile?.full_name ?? "Admin", {
                                userId: user?.id,
                                roles,
                              });
                              toast.success("Magical Moment approved & published");
                              void qc.invalidateQueries({ queryKey: ["st", "moments"] });
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Could not approve");
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Approve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditMoment(m)}
                        className="p-1 text-[color:var(--ink-soft)] hover:text-foreground"
                        aria-label={`Edit ${m.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            deleteMagicalMoment(m.id, { userId: user?.id, roles });
                            toast.success("Moment removed");
                            void qc.invalidateQueries({ queryKey: ["st", "moments"] });
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not delete moment",
                            );
                          }
                        }}
                        className="p-1 text-[color:var(--ink-soft)] hover:text-destructive"
                        aria-label={`Delete ${m.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  }
                >
                  <p className="text-sm text-foreground">{m.description}</p>
                  {linkedEvent && (
                    <div className="mt-2 rounded-[10px] border border-line bg-paper-2/50 px-3 py-1.5 text-xs text-[color:var(--ink-soft)]">
                      Linked Event: <strong>{linkedEvent.title}</strong> ({linkedEvent.start_date})
                    </div>
                  )}
                  {(m.media ?? []).length > 0 && (
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {m.media.slice(0, 3).map((item, idx) => (
                        <div
                          key={idx}
                          className="aspect-[4/3] overflow-hidden rounded-[10px] border border-line"
                        >
                          <GalleryMediaImage
                            item={item}
                            alt={m.title}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                  <AttachmentList items={m.media ?? []} />
                  <div className="mono mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    <span>By {m.teacher_name}</span>
                    <span>Visibility: {m.privacy_scope.replace(/_/g, " ")}</span>
                  </div>
                </SectionCard>
              );
            })}
          </div>
        )
      ) : albums.length === 0 ? (
        <SectionCard>
          <div className="py-12 text-center text-sm text-[color:var(--ink-soft)]">
            <Images className="mx-auto mb-2 h-6 w-6 opacity-60" />
            No school gallery albums yet. Create an album to publish campus event photos to the
            Student &amp; Parent Gallery.
          </div>
        </SectionCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {albums.map((album) => {
            const linkedEvent = album.calendar_event_id
              ? eventMap.get(album.calendar_event_id)
              : null;
            return (
              <SectionCard
                key={album.id}
                title={album.title}
                description={`${album.category} · ${album.event_date} · ${album.media.length} photo(s)`}
                actions={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill
                      status={
                        album.status === "published"
                          ? "published"
                          : album.status === "pending_approval"
                            ? "pending"
                            : "draft"
                      }
                    >
                      {album.status.replace(/_/g, " ")}
                    </StatusPill>
                    {album.status !== "published" && (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            approveGalleryAlbum(album.id, profile?.full_name ?? "Admin", {
                              userId: user?.id,
                              roles,
                            });
                            toast.success("Album approved & published to Gallery");
                            void qc.invalidateQueries({ queryKey: ["st", "gallery"] });
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not approve album",
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditAlbum(album)}
                      className="p-1 text-[color:var(--ink-soft)] hover:text-foreground"
                      aria-label={`Edit ${album.title}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          deleteGalleryAlbum(album.id, { userId: user?.id, roles });
                          toast.success("Gallery album removed");
                          void qc.invalidateQueries({ queryKey: ["st", "gallery"] });
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Could not delete album",
                          );
                        }
                      }}
                      className="p-1 text-[color:var(--ink-soft)] hover:text-destructive"
                      aria-label={`Delete ${album.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                }
              >
                {album.cover_media && (
                  <div className="mb-3 aspect-[16/9] overflow-hidden rounded-[12px] border border-line">
                    <GalleryMediaImage
                      item={album.cover_media}
                      alt={album.title}
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                {album.description && (
                  <p className="text-sm text-foreground">{album.description}</p>
                )}
                {linkedEvent && (
                  <div className="mt-2 rounded-[10px] border border-line bg-paper-2/50 px-3 py-1.5 text-xs text-[color:var(--ink-soft)]">
                    Linked Calendar Event: <strong>{linkedEvent.title}</strong>
                  </div>
                )}
                <div className="mono mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <span>By {album.created_by_name}</span>
                  <span>Scope: {album.privacy_scope.replace(/_/g, " ")}</span>
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}

      {momentModalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingMomentId ? "Edit Magical Moment" : "Celebrate a Magical Moment"}
              </h3>
              <button
                type="button"
                onClick={() => setMomentModalOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Class & Section" required>
                  <Select
                    value={classId}
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setStudentId("");
                    }}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Student" required>
                  <Select
                    value={studentId || classStudents[0]?.id || ""}
                    onChange={(e) => setStudentId(e.target.value)}
                  >
                    {classStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        #{s.roll_no} {s.full_name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Category">
                  <Select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MagicalMoment["category"])}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date">
                  <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
              </div>
              <Field label="Highlight Title" required>
                <TextInput
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Led Inter-House Science Showcase"
                />
              </Field>
              <Field label="Story / Achievement Description">
                <TextArea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Privacy Scope">
                  <Select
                    value={privacyScope}
                    onChange={(e) =>
                      setPrivacyScope(e.target.value as MagicalMoment["privacy_scope"])
                    }
                  >
                    <option value="teachers_and_parents">Teachers &amp; Parents</option>
                    <option value="class_only">Class Section Only</option>
                    <option value="staff_only">Staff Only</option>
                  </Select>
                </Field>
                <Field label="Workflow Status">
                  <Select
                    value={momentStatus}
                    onChange={(e) =>
                      setMomentStatus(e.target.value as NonNullable<MagicalMoment["status"]>)
                    }
                  >
                    <option value="published">Published (Live)</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="draft">Draft</option>
                  </Select>
                </Field>
              </div>
              <Field label="Link to Calendar Event (Optional)">
                <Select value={momentEventId} onChange={(e) => setMomentEventId(e.target.value)}>
                  <option value="">None</option>
                  {calendarEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.start_date})
                    </option>
                  ))}
                </Select>
              </Field>
              <FilePicker
                value={media}
                onChange={setMedia}
                folder="magical-moments"
                label="Attach photos / certificates"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setMomentModalOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveMomentMut.isPending}
                onClick={() => saveMomentMut.mutate()}
              >
                {editingMomentId ? "Update Moment" : "Save Moment"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {albumModalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingAlbumId ? "Edit Gallery Album" : "Create School Gallery Album"}
              </h3>
              <button
                type="button"
                onClick={() => setAlbumModalOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              {accessibleBranches.length > 1 && (
                <Field label="Branch">
                  <Select
                    value={albumBranchId}
                    disabled={Boolean(editingAlbumId)}
                    onChange={(e) => setAlbumBranchId(e.target.value)}
                  >
                    {accessibleBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Album Title" required>
                <TextInput
                  value={albumTitle}
                  onChange={(e) => setAlbumTitle(e.target.value)}
                  placeholder="e.g. Annual Sports Meet 2026"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Category">
                  <Select
                    value={albumCategory}
                    onChange={(e) => setAlbumCategory(e.target.value as GalleryAlbum["category"])}
                  >
                    {ALBUM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Event Date">
                  <TextInput
                    type="date"
                    value={albumDate}
                    onChange={(e) => setAlbumDate(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Description">
                <TextArea
                  rows={3}
                  value={albumDescription}
                  onChange={(e) => setAlbumDescription(e.target.value)}
                  placeholder="Highlights from the event..."
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Privacy Scope">
                  <Select
                    value={albumPrivacy}
                    onChange={(e) =>
                      setAlbumPrivacy(e.target.value as GalleryAlbum["privacy_scope"])
                    }
                  >
                    <option value="school_wide">School Wide</option>
                    <option value="class_only">Specific Classes Only</option>
                    <option value="staff_only">Staff Only</option>
                  </Select>
                </Field>
                <Field label="Approval Status">
                  <Select
                    value={albumStatus}
                    onChange={(e) => setAlbumStatus(e.target.value as GalleryAlbum["status"])}
                  >
                    <option value="published">Published (Live in Gallery)</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="draft">Draft</option>
                  </Select>
                </Field>
              </div>
              {albumPrivacy === "class_only" && (
                <div>
                  <div className="mb-1.5 text-xs font-medium text-[color:var(--ink-soft)]">
                    Select Authorized Classes
                  </div>
                  <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-[12px] border border-line bg-paper-2/50 p-2.5">
                    {classes.map((c) => {
                      const checked = albumClassIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1 text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setAlbumClassIds((prev) =>
                                e.target.checked
                                  ? [...prev, c.id]
                                  : prev.filter((id) => id !== c.id),
                              )
                            }
                            className="h-3.5 w-3.5 accent-[color:var(--signal)]"
                          />
                          {c.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <Field label="Link Calendar Event (Optional)">
                <Select value={albumEventId} onChange={(e) => setAlbumEventId(e.target.value)}>
                  <option value="">None</option>
                  {calendarEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.start_date})
                    </option>
                  ))}
                </Select>
              </Field>
              <FilePicker
                value={albumMedia}
                onChange={setAlbumMedia}
                folder="gallery-albums"
                accept="image/*"
                label="Upload album photos"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setAlbumModalOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveAlbumMut.isPending}
                onClick={() => saveAlbumMut.mutate()}
              >
                {editingAlbumId ? "Update Album" : "Save Album"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
