import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Image as ImageIcon, Sparkles, X } from "lucide-react";
import { Page, PageHeader } from "@/components/portal/page";
import { GalleryMediaImage } from "@/components/portal/gallery-media-image";
import { EmptyState, LoadingRows, StatusPill } from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { getMyIdentity, qk } from "@/lib/school-api";
import { listMagicalMoments, listPublishedGalleryForStudent, stQk } from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type { StoredAttachmentMeta } from "@/lib/storage/types";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

export const Route = createFileRoute("/_portal/gallery")({ component: GalleryPage });

type DisplayAlbum = {
  id: string;
  kind: "album" | "moment";
  title: string;
  description: string;
  date: string;
  category: string;
  cover: StoredAttachmentMeta | null;
  photos: StoredAttachmentMeta[];
};

function GalleryPage() {
  const { user, roles, profile } = useAuth();
  const qc = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [openAlbumId, setOpenAlbumId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState(0);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "gallery"] });
      void qc.invalidateQueries({ queryKey: ["st", "moments"] });
    });
  }, [qc]);

  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const student = meQ.data?.student ?? null;

  const albumsQ = useQuery({
    queryKey: [...stQk.gallery(profile?.campus_id), "student", student?.id],
    enabled: !!student,
    queryFn: () =>
      listPublishedGalleryForStudent(
        student!.id,
        student!.class_id,
        profile?.campus_id ?? undefined,
      ),
  });

  const momentsQ = useQuery({
    queryKey: [...stQk.moments(student?.class_id), "student-gallery"],
    enabled: !!student,
    queryFn: () =>
      listMagicalMoments(student!.class_id, {
        userId: user?.id,
        roles: roles.length ? roles : ["student"],
      }),
  });

  const combinedAlbums = useMemo<DisplayAlbum[]>(() => {
    const out: DisplayAlbum[] = [];

    for (const a of albumsQ.data ?? []) {
      const photos = a.media.length > 0 ? a.media : a.cover_media ? [a.cover_media] : [];
      out.push({
        id: `album:${a.id}`,
        kind: "album",
        title: a.title,
        description: a.description,
        date: a.event_date,
        category: a.category,
        cover: a.cover_media ?? photos[0] ?? null,
        photos,
      });
    }

    for (const m of momentsQ.data ?? []) {
      const effStatus = m.status ?? "published";
      if (effStatus !== "published" || m.privacy_scope === "staff_only") continue;
      out.push({
        id: `moment:${m.id}`,
        kind: "moment",
        title: m.title,
        description: m.description,
        date: m.date,
        category: "Magical Moments",
        cover: m.media[0] ?? null,
        photos: m.media ?? [],
      });
    }

    return out.sort((a, b) => b.date.localeCompare(a.date));
  }, [albumsQ.data, momentsQ.data]);

  const categories = useMemo(() => {
    const set = new Set<string>(["All"]);
    for (const a of combinedAlbums) set.add(a.category);
    return Array.from(set);
  }, [combinedAlbums]);

  const filteredAlbums = useMemo(
    () =>
      categoryFilter === "All"
        ? combinedAlbums
        : combinedAlbums.filter((a) => a.category === categoryFilter),
    [combinedAlbums, categoryFilter],
  );

  const activeAlbum = combinedAlbums.find((g) => g.id === openAlbumId) ?? null;
  const photos = activeAlbum?.photos ?? [];

  return (
    <Page>
      <PageHeader
        title="Gallery"
        subtitle="Approved school event albums and classroom Magical Moments."
      />

      {categories.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                categoryFilter === cat
                  ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                  : "border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {meQ.isLoading || albumsQ.isLoading || momentsQ.isLoading ? (
        <LoadingRows rows={4} height={140} />
      ) : filteredAlbums.length === 0 ? (
        <EmptyState
          icon={ImageIcon}
          title="No published gallery albums yet"
          description="Approved event albums and shared class Magical Moments will appear here."
        />
      ) : (
        <div className="[column-count:1] gap-4 sm:[column-count:2] lg:[column-count:3]">
          {filteredAlbums.map((g, i) => (
            <motion.button
              key={g.id}
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              onClick={() => {
                setOpenAlbumId(g.id);
                setLightbox(0);
              }}
              className="card-surface card-hover mb-4 block w-full break-inside-avoid overflow-hidden text-left"
            >
              {g.cover ? (
                <div className="relative aspect-[4/3] overflow-hidden">
                  <GalleryMediaImage
                    item={g.cover}
                    alt={g.title}
                    className="h-full w-full object-cover transition duration-500 hover:scale-105"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 border-b border-line bg-[color:var(--signal-soft)]/50 px-4 py-3 text-xs font-semibold text-[color:var(--signal)]">
                  <Sparkles className="h-4 w-4" /> Classroom Highlight
                </div>
              )}
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-semibold">{g.title}</div>
                  {g.kind === "moment" && (
                    <StatusPill status="published">
                      <Sparkles className="mr-1 h-3 w-3" /> Moment
                    </StatusPill>
                  )}
                </div>
                {g.description && (
                  <p className="mt-1 line-clamp-3 text-xs text-[color:var(--ink-soft)]">
                    {g.description}
                  </p>
                )}
                <div className="mono mt-2 text-[11px] text-[color:var(--ink-soft)]">
                  {format(new Date(`${g.date}T12:00:00`), "d MMM yyyy")}
                  {g.photos.length > 0 ? ` · ${g.photos.length} photo(s)` : " · Story Highlight"}
                </div>
              </div>
            </motion.button>
          ))}
        </div>
      )}

      <AnimatePresence>
        {activeAlbum && photos.length === 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-4"
            onClick={() => setOpenAlbumId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
            >
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--signal)]">
                    {activeAlbum.category} ·{" "}
                    {format(new Date(`${activeAlbum.date}T12:00:00`), "d MMM yyyy")}
                  </div>
                  <h3 className="mt-1 text-lg font-semibold">{activeAlbum.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenAlbumId(null)}
                  className="rounded-full p-1 hover:bg-paper-2"
                  aria-label="Close highlight"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-sm leading-relaxed text-foreground">
                {activeAlbum.description || "Shared classroom highlight."}
              </p>
            </div>
          </motion.div>
        )}
        {activeAlbum && photos.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] grid place-items-center bg-black/85 p-4"
            onClick={() => setOpenAlbumId(null)}
          >
            <button
              type="button"
              className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white"
              onClick={() => setOpenAlbumId(null)}
              aria-label="Close lightbox"
            >
              <X className="h-5 w-5" />
            </button>
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  className="absolute left-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightbox((l) => (l - 1 + photos.length) % photos.length);
                  }}
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  className="absolute right-4 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightbox((l) => (l + 1) % photos.length);
                  }}
                  aria-label="Next photo"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
            <div onClick={(e) => e.stopPropagation()} className="max-h-[85vh] max-w-[90vw]">
              <GalleryMediaImage
                item={photos[lightbox]}
                alt={activeAlbum.title}
                className="max-h-[80vh] max-w-[88vw] rounded-2xl object-contain shadow-2xl"
              />
            </div>
            <div className="mono absolute bottom-6 left-1/2 -translate-x-1/2 text-xs text-white/80">
              {activeAlbum.title} · {lightbox + 1}/{photos.length}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Page>
  );
}
