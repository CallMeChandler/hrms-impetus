"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { FileText, Megaphone, MoreHorizontal, Paperclip, Pin, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState } from "@/components/ui/primitives";
import { Checkbox, Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { useAction } from "@/components/ui/use-action";
import { formatDate, formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

type Opt = { id: string; name: string };
type AudienceOpts = { branches: Opt[]; departments: Opt[] };
type Cat = { value: string; label: string };
type FileRef = { id: string; name: string; size: number; mimeType?: string };

type Item = {
  id: string;
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  requiresAck: boolean;
  acked: boolean;
  author: string | null;
  branchIds: string[];
  departmentIds: string[];
  publishAt: string;
  expiresAt: string | null;
  state: "draft" | "scheduled" | "expired" | "live";
  inAudience: boolean;
  attachments: FileRef[];
};

function audienceLabel(a: { branchIds: string[]; departmentIds: string[] }, opts: AudienceOpts) {
  const pick = (ids: string[], list: Opt[]) => ids.map((id) => list.find((x) => x.id === id)?.name).filter(Boolean).join(", ");
  const parts = [];
  if (a.branchIds.length) parts.push(`${pick(a.branchIds, opts.branches)} office`);
  if (a.departmentIds.length) parts.push(pick(a.departmentIds, opts.departments));
  return parts.length ? parts.join(", ") : "Everyone";
}

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const sizeLabel = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/* ───────── Feed ───────── */

export function AnnouncementFeed({ items, canEdit, canArchive, audience, categories }: { items: Item[]; canEdit: boolean; canArchive: boolean; audience: AudienceOpts; categories: Cat[] }) {
  const [editing, setEditing] = React.useState<Item | null>(null);
  const [report, setReport] = React.useState<Item | null>(null);
  const catLabel = (c: string) => categories.find((x) => x.value === c)?.label ?? c;

  React.useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);

  if (!items.length) return <Card><EmptyState icon={<Megaphone />} title="No announcements right now" description="Company news, HR notices and policy updates show up here." /></Card>;
  return (
    <div className="flex max-w-[820px] flex-col gap-4">
      {items.map((a) => (
        <Announcement
          key={a.id}
          a={a}
          category={catLabel(a.category)}
          audienceText={audienceLabel(a, audience)}
          canEdit={canEdit}
          canArchive={canArchive}
          onEdit={() => setEditing(a)}
          onReport={() => setReport(a)}
        />
      ))}
      {editing && <AnnouncementDialog open onClose={() => setEditing(null)} audience={audience} categories={categories} item={editing} />}
      {report && <AckReport item={report} onClose={() => setReport(null)} />}
    </div>
  );
}

function Announcement({ a, category, audienceText, canEdit, canArchive, onEdit, onReport }: { a: Item; category: string; audienceText: string; canEdit: boolean; canArchive: boolean; onEdit: () => void; onReport: () => void }) {
  const confirm = useConfirm();
  const ack = useAction(A.acknowledgeAction);
  const archive = useAction(A.archiveAnnouncementAction);
  const long = a.body.length > 600 || a.body.split("\n").length > 8;
  const [open, setOpen] = React.useState(!long);
  const manage = canEdit || canArchive;
  return (
    <Card id={a.id} className={cn("scroll-mt-24 p-5 sm:p-6", a.state !== "live" && "border-dashed")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-500">
            {a.pinned && (
              <span className="inline-flex items-center gap-1 font-medium text-red-700">
                <Pin className="size-3.5" />
                Pinned
              </span>
            )}
            <span className="font-medium text-ink-700">{category}</span>
            {a.state === "draft" && <Badge tone="neutral">Draft</Badge>}
            {a.state === "scheduled" && <Badge tone="navy">Goes out {formatDateTime(a.publishAt)}</Badge>}
            {a.state === "expired" && <Badge tone="neutral">Expired</Badge>}
            {manage && !a.inAudience && <Badge tone="outline">Not meant for you</Badge>}
          </p>
          <h2 className="mt-1.5 text-balance text-[17px] font-semibold leading-snug text-ink-900">{a.title}</h2>
          <p className="mt-1 text-[12.5px] text-ink-500">
            {a.author ?? "HR"}, {formatDate(a.publishAt.slice(0, 10), "long")}
            {audienceText !== "Everyone" && <>. For {audienceText}</>}
          </p>
        </div>
        {manage && (
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="More actions">
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent align="end">
              {canEdit && <MenuItem onSelect={onEdit}>Edit</MenuItem>}
              {canEdit && a.requiresAck && <MenuItem onSelect={onReport}>See who has read it</MenuItem>}
              {canArchive && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    tone="danger"
                    onSelect={async () => {
                      const c = await confirm({ title: "Archive this announcement?", description: "It disappears from everyone's feed. The record is kept.", confirmLabel: "Archive", tone: "danger" });
                      if (c.ok) archive.run({ id: a.id });
                    }}
                  >
                    Archive
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        )}
      </div>
      <div className={cn("relative mt-3", !open && "max-h-[168px] overflow-hidden")}>
        <p className="whitespace-pre-line break-words text-[14px] leading-relaxed text-ink-800">{a.body}</p>
        {!open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-white" aria-hidden />}
      </div>
      {long && (
        <Button variant="link" size="sm" className="mt-1 px-0" onClick={() => setOpen((o) => !o)}>
          {open ? "Show less" : "Read the rest"}
        </Button>
      )}
      {a.attachments.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {a.attachments.map((f) => (
            <li key={f.id}>
              <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-[8px] border border-ink-200 px-2.5 py-1 text-[12.5px] text-ink-700 hover:border-ink-300 hover:bg-ink-50">
                <Paperclip className="size-3.5" />
                {f.name}
                <span className="text-ink-400">{sizeLabel(f.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {a.requiresAck && a.state === "live" && a.inAudience && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-ink-50 px-4 py-3">
          <p className="text-[13px] text-ink-700">{a.acked ? "You've confirmed you read this." : "HR has asked everyone to confirm they've read this."}</p>
          {!a.acked && (
            <Button size="sm" loading={ack.pending} onClick={() => ack.run({ id: a.id })}>
              I&apos;ve read this
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function AckReport({ item, onClose }: { item: Item; onClose: () => void }) {
  const load = useAction(A.ackReportAction, { refresh: false });
  const [rows, setRows] = React.useState<{ name: string; ackedAt: string | null }[] | null>(null);
  React.useEffect(() => {
    load.run({ id: item.id }).then((r) => r.ok && setRows(r.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);
  const done = rows?.filter((r) => r.ackedAt) ?? [];
  const waiting = rows?.filter((r) => !r.ackedAt) ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Who has read it" description={rows ? `${done.length} of ${rows.length} people have confirmed.` : "Loading"} size="md">
        {rows && (
          <div className="grid gap-5 sm:grid-cols-2">
            {[
              { title: "Waiting", list: waiting },
              { title: "Confirmed", list: done },
            ].map((g) => (
              <div key={g.title}>
                <h3 className="mb-2 text-[13px] font-semibold text-ink-900">
                  {g.title} <span className="font-normal text-ink-500">{g.list.length}</span>
                </h3>
                <ul className="flex max-h-[320px] flex-col gap-1.5 overflow-y-auto text-[13px] scrollbar-thin">
                  {g.list.map((r) => (
                    <li key={r.name} className="flex justify-between gap-2">
                      <span className="truncate text-ink-800">{r.name}</span>
                      {r.ackedAt && <span className="shrink-0 text-ink-500">{formatDate(r.ackedAt.slice(0, 10))}</span>}
                    </li>
                  ))}
                  {!g.list.length && <li className="text-ink-400">Nobody</li>}
                </ul>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Editor ───────── */

export function NewAnnouncementButton({ audience, categories, openInitially }: { audience: AudienceOpts; categories: Cat[]; openInitially: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(openInitially);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        New announcement
      </Button>
      {open && (
        <AnnouncementDialog
          open
          onClose={() => {
            setOpen(false);
            if (openInitially) router.replace("/announcements", { scroll: false });
          }}
          audience={audience}
          categories={categories}
          item={null}
        />
      )}
    </>
  );
}

function AudiencePicker({ audience, branchIds, departmentIds, onChange }: { audience: AudienceOpts; branchIds: string[]; departmentIds: string[]; onChange: (b: string[], d: string[]) => void }) {
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-800">Offices</legend>
        <div className="flex flex-col gap-2">
          {audience.branches.map((b) => (
            <Checkbox key={b.id} label={b.name} checked={branchIds.includes(b.id)} onChange={(e) => onChange(toggle(branchIds, b.id, e.target.checked), departmentIds)} />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-800">Departments</legend>
        <div className="flex max-h-[148px] flex-col gap-2 overflow-y-auto scrollbar-thin">
          {audience.departments.map((d) => (
            <Checkbox key={d.id} label={d.name} checked={departmentIds.includes(d.id)} onChange={(e) => onChange(branchIds, toggle(departmentIds, d.id, e.target.checked))} />
          ))}
        </div>
      </fieldset>
      <p className="text-[12.5px] text-ink-500 sm:col-span-2">Leave both empty to reach everyone. Ticking both narrows it to people in those departments at those offices.</p>
    </div>
  );
}

function AnnouncementDialog({ open, onClose, item, audience, categories }: { open: boolean; onClose: () => void; item: Item | null; audience: AudienceOpts; categories: Cat[] }) {
  const [title, setTitle] = React.useState(item?.title ?? "");
  const [body, setBody] = React.useState(item?.body ?? "");
  const [category, setCategory] = React.useState(item?.category ?? "announcement");
  const [branchIds, setBranchIds] = React.useState(item?.branchIds ?? []);
  const [departmentIds, setDepartmentIds] = React.useState(item?.departmentIds ?? []);
  const [pinned, setPinned] = React.useState(item?.pinned ?? false);
  const [requiresAck, setRequiresAck] = React.useState(item?.requiresAck ?? false);
  const [schedule, setSchedule] = React.useState(item?.state === "scheduled");
  const [publishAt, setPublishAt] = React.useState(item?.state === "scheduled" ? toLocalInput(item.publishAt) : "");
  const [expiresAt, setExpiresAt] = React.useState(toLocalInput(item?.expiresAt ?? null));
  const [files, setFiles] = React.useState<Uploaded[]>(item?.attachments.map((f) => ({ id: f.id, name: f.name, size: f.size, mimeType: f.mimeType ?? "" })) ?? []);
  const save = useAction(A.saveAnnouncementAction, { onSuccess: onClose });
  const isLive = item && item.state !== "draft";

  const run = (status: "draft" | "published") =>
    save.run({
      id: item?.id ?? null,
      title,
      body,
      category,
      branchIds,
      departmentIds,
      pinned,
      requiresAck,
      publishAt: schedule && publishAt ? new Date(publishAt).toISOString() : item && item.state !== "draft" && item.state !== "scheduled" ? item.publishAt : null,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      attachmentFileIds: files.map((f) => f.id),
      status,
    });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="lg"
        title={item ? "Edit announcement" : "New announcement"}
        description={isLive ? "Changes show straight away. People aren't notified again." : "Everyone in the audience gets a notification and an email when it goes out."}
        footer={
          <>
            {!isLive && (
              <Button variant="secondary" loading={save.pending} onClick={() => run("draft")}>
                Save draft
              </Button>
            )}
            <Button loading={save.pending} onClick={() => run("published")} disabled={schedule && !publishAt}>
              {isLive ? "Save changes" : schedule ? "Schedule" : "Publish now"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
            <Field label="Title" htmlFor="an-t" error={save.fieldErrors.title}>
              <Input id="an-t" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </Field>
            <Field label="Type" htmlFor="an-c">
              <Select id="an-c" value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Message" htmlFor="an-b" hint="Leave a blank line between paragraphs." error={save.fieldErrors.body}>
            <Textarea id="an-b" rows={7} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <Field label="Attachments">
            <FileUpload category="attachment" value={files} onChange={setFiles} multiple max={10} />
          </Field>
          <div className="rounded-[12px] border border-ink-200 p-4">
            <p className="mb-3 text-[13.5px] font-semibold text-ink-900">Who should see it</p>
            <AudiencePicker
              audience={audience}
              branchIds={branchIds}
              departmentIds={departmentIds}
              onChange={(b, d) => {
                setBranchIds(b);
                setDepartmentIds(d);
              }}
            />
          </div>
          <div className="flex flex-col gap-3">
            <Switch checked={pinned} onCheckedChange={setPinned} label="Pin to the top" description="Stays above newer announcements." />
            <Switch checked={requiresAck} onCheckedChange={setRequiresAck} label="Ask people to confirm" description="Each person taps to say they've read it." />
            {!isLive && <Switch checked={schedule} onCheckedChange={setSchedule} label="Publish later" description="Pick when it goes out." />}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {schedule && !isLive && (
              <Field label="Goes out on" htmlFor="an-p" error={save.fieldErrors.publishAt}>
                <Input id="an-p" type="datetime-local" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
              </Field>
            )}
            <Field label="Remove from the feed on (optional)" htmlFor="an-x" error={save.fieldErrors.expiresAt}>
              <Input id="an-x" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </Field>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Library ───────── */

type Doc = { id: string; title: string; category: string; description: string | null; version: string | null; fileId: string; name: string; size: number; mimeType: string; createdAt: string; branchIds: string[]; departmentIds: string[] };

export function Library({ docs, canArchive, audience }: { docs: Doc[]; canArchive: boolean; audience: AudienceOpts }) {
  const confirm = useConfirm();
  const remove = useAction(A.archiveLibraryDocAction);
  if (!docs.length) return <Card><EmptyState icon={<FileText />} title="The library is empty" description="Leave policy, the employee handbook and other company documents go here." /></Card>;
  const groups = [...new Set(docs.map((d) => d.category))];
  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => (
        <Card key={g} className="overflow-hidden">
          <h2 className="px-5 pb-2 pt-4 text-[14px] font-semibold text-ink-900">{g}</h2>
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {docs
              .filter((d) => d.category === g)
              .map((d) => {
                const aud = audienceLabel(d, audience);
                return (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-navy-50 text-navy-700">
                      <FileText className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <a href={`/api/files/${d.fileId}`} target="_blank" rel="noreferrer" className="block truncate text-[14px] font-medium text-ink-900 hover:text-navy-700 hover:underline">
                        {d.title}
                      </a>
                      <p className="truncate text-[12.5px] text-ink-500">
                        {[d.version && `Version ${d.version}`, `Added ${formatDate(d.createdAt.slice(0, 10))}`, sizeLabel(d.size), aud !== "Everyone" && `For ${aud}`].filter(Boolean).join(", ")}
                      </p>
                      {d.description && <p className="mt-0.5 text-[13px] text-ink-600">{d.description}</p>}
                    </div>
                    <Button variant="ghost" size="sm" asChild>
                      <a href={`/api/files/${d.fileId}?download=1`}>Download</a>
                    </Button>
                    {canArchive && (
                      <Button
                        variant="danger-ghost"
                        size="sm"
                        onClick={async () => {
                          const c = await confirm({ title: `Remove "${d.title}"?`, description: "It's taken out of the library. The file is kept in the records.", confirmLabel: "Remove", tone: "danger" });
                          if (c.ok) remove.run({ id: d.id });
                        }}
                      >
                        Remove
                      </Button>
                    )}
                  </li>
                );
              })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

export function NewLibraryDocButton({ audience }: { audience: AudienceOpts }) {
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("Policy");
  const [description, setDescription] = React.useState("");
  const [version, setVersion] = React.useState("");
  const [files, setFiles] = React.useState<Uploaded[]>([]);
  const [branchIds, setBranchIds] = React.useState<string[]>([]);
  const [departmentIds, setDepartmentIds] = React.useState<string[]>([]);
  const reset = () => {
    setOpen(false);
    setTitle("");
    setDescription("");
    setVersion("");
    setFiles([]);
    setBranchIds([]);
    setDepartmentIds([]);
  };
  const save = useAction(A.saveLibraryDocAction, { onSuccess: reset });
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        Add a document
      </Button>
      <Dialog open={open} onOpenChange={(o) => !o && reset()}>
        <DialogContent
          size="lg"
          title="Add to the policy library"
          footer={
            <>
              <Button variant="secondary" onClick={reset}>
                Cancel
              </Button>
              <Button loading={save.pending} disabled={!files.length} onClick={() => save.run({ title, category, description, version, fileId: files[0]?.id ?? "", branchIds, departmentIds })}>
                Add document
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="File" error={save.fieldErrors.fileId}>
              <FileUpload
                category="attachment"
                value={files}
                onChange={setFiles}
                max={1}
                accept="application/pdf,image/jpeg,image/png"
                onUploaded={(f) => !title && setTitle(f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "))}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px_120px]">
              <Field label="Title" htmlFor="lb-t" error={save.fieldErrors.title}>
                <Input id="lb-t" value={title} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <Field label="Section" htmlFor="lb-c" error={save.fieldErrors.category}>
                <Input id="lb-c" value={category} onChange={(e) => setCategory(e.target.value)} list="lb-cats" />
                <datalist id="lb-cats">
                  {["Policy", "Handbook", "Forms", "Benefits", "IT and security"].map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="Version" htmlFor="lb-v">
                <Input id="lb-v" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="2027.1" />
              </Field>
            </div>
            <Field label="Short description (optional)" htmlFor="lb-d">
              <Input id="lb-d" value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div className="rounded-[12px] border border-ink-200 p-4">
              <p className="mb-3 text-[13.5px] font-semibold text-ink-900">Who can see it</p>
              <AudiencePicker
                audience={audience}
                branchIds={branchIds}
                departmentIds={departmentIds}
                onChange={(b, d) => {
                  setBranchIds(b);
                  setDepartmentIds(d);
                }}
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
