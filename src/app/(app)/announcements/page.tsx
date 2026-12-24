import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listLibrary, visibleAnnouncements } from "@/server/services/announcements";
import { getSetting } from "@/server/services/settings";
import { lookups } from "@/server/services/employees";
import { ANNOUNCEMENT_CATEGORIES } from "@/server/db/defaults";
import { files } from "@/server/db/schema";
import { PageHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/menu";
import { AnnouncementFeed, Library, NewAnnouncementButton, NewLibraryDocButton } from "./announcements-client";

export const metadata = { title: "Announcements" };

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ tab?: string; new?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).announcements) notFound();
  const canCreate = can(ctx, "announcements.create");
  const canEdit = can(ctx, "announcements.edit");
  const canArchive = can(ctx, "announcements.archive");
  const tab = sp.tab === "library" ? "library" : "feed";
  const lk = await lookups(db);
  const audience = { branches: lk.branches.map((b) => ({ id: b.id, name: b.name })), departments: lk.departments.map((d) => ({ id: d.id, name: d.name })) };
  const categories = Object.entries(ANNOUNCEMENT_CATEGORIES).map(([value, label]) => ({ value, label }));

  let body: React.ReactNode;
  if (tab === "feed") {
    const list = await visibleAnnouncements(ctx, db, 100);
    const fileIds = [...new Set(list.flatMap((a) => a.attachmentFileIds))];
    const names = fileIds.length ? await db.select({ id: files.id, name: files.originalName, size: files.size, mimeType: files.mimeType }).from(files).where(inArray(files.id, fileIds)) : [];
    const now = new Date();
    body = (
      <AnnouncementFeed
        canEdit={canEdit}
        canArchive={canArchive}
        audience={audience}
        categories={categories}
        items={list.map((a) => ({
          id: a.id,
          title: a.title,
          body: a.body,
          category: a.category,
          pinned: a.pinned,
          requiresAck: a.requiresAck,
          acked: a.acked,
          author: a.author,
          branchIds: a.branchIds ?? [],
          departmentIds: a.departmentIds ?? [],
          publishAt: a.publishAt.toISOString(),
          expiresAt: a.expiresAt?.toISOString() ?? null,
          state: a.status === "draft" ? "draft" : a.publishAt > now ? "scheduled" : a.expiresAt && a.expiresAt <= now ? "expired" : "live",
          inAudience: a.inAudience,
          attachments: names.filter((f) => a.attachmentFileIds.includes(f.id)),
        }))}
      />
    );
  } else {
    const docs = await listLibrary(ctx, db);
    body = (
      <Library
        canArchive={canArchive}
        audience={audience}
        docs={docs.map((d) => ({ id: d.d.id, title: d.d.title, category: d.d.category, description: d.d.description, version: d.d.version, fileId: d.d.fileId, name: d.name, size: d.size, mimeType: d.mimeType, createdAt: d.d.createdAt.toISOString(), branchIds: d.d.branchIds ?? [], departmentIds: d.d.departmentIds ?? [] }))}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Announcements"
        description={tab === "library" ? "Policies, handbooks and forms for everyone." : undefined}
        actions={canCreate ? tab === "feed" ? <NewAnnouncementButton audience={audience} categories={categories} openInitially={sp.new === "1"} /> : <NewLibraryDocButton audience={audience} /> : undefined}
      />
      <LinkTabs
        tabs={[
          { key: "feed", label: "Announcements" },
          { key: "library", label: "Policy library" },
        ]}
      />
      {body}
    </>
  );
}
