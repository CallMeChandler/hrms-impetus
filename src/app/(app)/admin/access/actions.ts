"use server";
import { z } from "zod";
import { action, zId, zOptText, zText } from "@/server/lib/action";
import { deleteRole, saveRole, setUserGrants, setUserRoles, signOutEverywhere } from "@/server/services/access";

export const saveRoleAction = action(
  z.object({ id: zId.nullish(), name: zText(60, "Name"), description: zOptText(200), permissions: z.array(z.string().max(60)).max(200) }),
  async (ctx, input, db) => {
    const r = await saveRole(ctx, db, input);
    return { data: { id: r.id }, message: input.id ? "Role saved. It applies on everyone's next page load." : "Role created." };
  },
);

export const deleteRoleAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await deleteRole(ctx, db, id);
  return { data: null, message: "Role deleted." };
});

const zBranches = z.array(zId).max(10).nullable();

export const setUserAccessAction = action(
  z.object({
    userId: zId,
    roles: z.array(z.object({ roleId: zId, branchIds: zBranches })).max(20),
    grants: z.array(z.object({ permission: z.string().max(60), allow: z.boolean(), branchIds: zBranches })).max(200),
  }),
  async (ctx, { userId, roles, grants }, db) => {
    await setUserRoles(ctx, db, userId, roles);
    await setUserGrants(ctx, db, userId, grants);
    return { data: null, message: "Access updated." };
  },
);

export const signOutEverywhereAction = action(z.object({ userId: zId }), async (ctx, { userId }, db) => {
  await signOutEverywhere(ctx, db, userId);
  return { data: null, message: "Signed out of every device." };
});
