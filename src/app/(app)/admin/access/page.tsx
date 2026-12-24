import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listPeopleAccess, listRoles } from "@/server/services/access";
import { lookups } from "@/server/services/employees";
import { PageHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/menu";
import { PERMISSION_MODULES, ACTION_LABELS, PRIVILEGED_PERMISSIONS } from "@/lib/permissions";
import { RolesManager, PeopleAccess } from "./access-client";

export const metadata = { title: "Roles and access" };

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireContext();
  if (!ctx.isSuperadmin) notFound();
  const sp = await searchParams;
  const db = await getDb();
  const [roles, people, lk] = await Promise.all([listRoles(ctx, db), listPeopleAccess(ctx, db), lookups(db)]);
  const modules = PERMISSION_MODULES.map((m) => ({
    key: m.key,
    label: m.label,
    description: m.description,
    branchScoped: Boolean(m.branchScoped),
    actions: Object.entries(m.actions).map(([a, label]) => ({ key: a, label: label as string, privileged: PRIVILEGED_PERMISSIONS.has(`${m.key}.${a}`) })),
  }));
  const tab = sp.tab ?? "roles";
  return (
    <>
      <PageHeader
        title="Roles and access"
        description="Only the two Superadmins can change roles and permissions. Each change asks you to confirm with a fresh sign-in code."
      />
      <LinkTabs
        tabs={[
          { key: "roles", label: "Roles", count: roles.length },
          { key: "people", label: "People", count: people.length },
        ]}
      />
      {tab === "roles" ? (
        <RolesManager roles={roles} modules={modules} actionLabels={ACTION_LABELS} />
      ) : (
        <PeopleAccess
          people={people.map((p) => ({ ...p, lastLoginAt: p.lastLoginAt?.toISOString() ?? null, grants: p.grants.map((g) => ({ permission: g.permission, allow: g.allow, branchIds: g.branchIds })) }))}
          roles={roles.map((r) => ({ id: r.id, key: r.key, name: r.name }))}
          branches={lk.branches.map((b) => ({ id: b.id, name: b.name }))}
          modules={modules}
        />
      )}
    </>
  );
}
