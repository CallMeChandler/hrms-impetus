import "server-only";
import { and, desc, eq } from "drizzle-orm";
import type { Tx } from "../db";
import { assetUsageLog, officialAssets, users, employees } from "../db/schema";
import { readStoredFile, sniffMime, storeFile } from "../lib/storage";
import { assertCan, assertRecentAuth, can, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";

export type AssetKind = "stamp" | "signature";

/**
 * The official stamp and signature are stored encrypted in private storage. Their bytes are
 * only read server-side during PDF generation, or by holders of official_assets.manage.
 * They never go to the client bundle or a public URL.
 */

export async function seedOfficialAsset(db: Tx, kind: AssetKind, png: Buffer, label: string) {
  const existing = await db.query.officialAssets.findFirst({ where: eq(officialAssets.kind, kind) });
  if (existing) return existing;
  const file = await storeFile(db, { data: png, originalName: `${kind}.png`, mimeType: "image/png", category: "official_asset", uploadedBy: null });
  const [row] = await db.insert(officialAssets).values({ kind, version: 1, label, fileId: file.id, status: "active" }).returning();
  return row;
}

export async function getActiveAsset(db: Tx, kind: AssetKind) {
  const asset = await db.query.officialAssets.findFirst({
    where: and(eq(officialAssets.kind, kind), eq(officialAssets.status, "active")),
    orderBy: desc(officialAssets.version),
  });
  if (!asset) return null;
  const stored = await readStoredFile(db, asset.fileId);
  if (!stored) return null;
  return { asset, png: stored.data };
}

export async function activeAssetAvailability(db: Tx) {
  const rows = await db.select().from(officialAssets).where(eq(officialAssets.status, "active"));
  return { stamp: rows.some((r) => r.kind === "stamp"), signature: rows.some((r) => r.kind === "signature") };
}

/** What the current user may apply. Depends on permission AND an active asset existing. */
export async function stampingOptions(ctx: Ctx, db: Tx) {
  const avail = await activeAssetAvailability(db);
  return {
    canStamp: can(ctx, "stamp.apply") && avail.stamp,
    canSign: can(ctx, "signature.apply") && avail.signature,
    stampAvailable: avail.stamp,
    signatureAvailable: avail.signature,
  };
}

export async function listAssets(ctx: Ctx, db: Tx) {
  assertCan(ctx, "official_assets.manage");
  return db
    .select({ a: officialAssets, uploader: users.displayName })
    .from(officialAssets)
    .leftJoin(users, eq(users.id, officialAssets.uploadedBy))
    .orderBy(officialAssets.kind, desc(officialAssets.version));
}

export async function readAssetImage(ctx: Ctx, db: Tx, assetId: string) {
  assertCan(ctx, "official_assets.manage");
  const asset = await db.query.officialAssets.findFirst({ where: eq(officialAssets.id, assetId) });
  if (!asset) return null;
  const stored = await readStoredFile(db, asset.fileId);
  if (!stored) return null;
  await audit(db, ctx, { action: "official_asset.view", entityType: "official_asset", entityId: asset.id, summary: `Viewed ${asset.kind} v${asset.version}` });
  return stored.data;
}

export async function uploadAsset(ctx: Ctx, db: Tx, kind: AssetKind, data: Buffer, label: string) {
  assertCan(ctx, "official_assets.manage");
  assertRecentAuth(ctx);
  if (sniffMime(data, "image/png") !== "image/png") throw new UserError("Upload a PNG image (a transparent background works best).");
  if (data.length > 5 * 1024 * 1024) throw new UserError("The image must be smaller than 5 MB.");
  return db.transaction(async (tx) => {
    const prev = await tx.query.officialAssets.findFirst({ where: eq(officialAssets.kind, kind), orderBy: desc(officialAssets.version) });
    await tx.update(officialAssets).set({ status: "retired" }).where(and(eq(officialAssets.kind, kind), eq(officialAssets.status, "active")));
    const file = await storeFile(tx, { data, originalName: `${kind}.png`, mimeType: "image/png", category: "official_asset", uploadedBy: ctx.user.id });
    const [row] = await tx
      .insert(officialAssets)
      .values({ kind, version: (prev?.version ?? 0) + 1, label, fileId: file.id, uploadedBy: ctx.user.id, status: "active" })
      .returning();
    await audit(tx, ctx, {
      action: "official_asset.upload",
      entityType: "official_asset",
      entityId: row.id,
      summary: `Uploaded ${kind} version ${row.version}`,
    });
    return row;
  });
}

export async function revokeAsset(ctx: Ctx, db: Tx, assetId: string) {
  assertCan(ctx, "official_assets.manage");
  assertRecentAuth(ctx);
  const a = await db.query.officialAssets.findFirst({ where: eq(officialAssets.id, assetId) });
  if (!a) throw new UserError("That asset no longer exists.");
  if (a.status === "revoked") return a;
  await db.transaction(async (tx) => {
    await tx.update(officialAssets).set({ status: "revoked", revokedAt: new Date(), revokedBy: ctx.user.id }).where(eq(officialAssets.id, assetId));
    await audit(tx, ctx, { action: "official_asset.revoke", entityType: "official_asset", entityId: a.id, summary: `Revoked ${a.kind} version ${a.version}` });
  });
  return a;
}

export async function reactivateAsset(ctx: Ctx, db: Tx, assetId: string) {
  assertCan(ctx, "official_assets.manage");
  assertRecentAuth(ctx);
  const a = await db.query.officialAssets.findFirst({ where: eq(officialAssets.id, assetId) });
  if (!a) throw new UserError("That asset no longer exists.");
  if (a.status === "revoked") throw new UserError("Revoked assets can't be reactivated. Upload a new version instead.");
  await db.transaction(async (tx) => {
    await tx.update(officialAssets).set({ status: "retired" }).where(and(eq(officialAssets.kind, a.kind), eq(officialAssets.status, "active")));
    await tx.update(officialAssets).set({ status: "active" }).where(eq(officialAssets.id, a.id));
    await audit(tx, ctx, { action: "official_asset.activate", entityType: "official_asset", entityId: a.id, summary: `Made ${a.kind} version ${a.version} active` });
  });
}

export async function logAssetUse(
  tx: Tx,
  ctx: Ctx,
  asset: typeof officialAssets.$inferSelect,
  doc: { type: string; id: string; ref: string; revision: number; employeeId: string },
) {
  await tx.insert(assetUsageLog).values({
    assetId: asset.id,
    assetKind: asset.kind,
    assetVersion: asset.version,
    userId: ctx.user.id,
    documentType: doc.type,
    documentId: doc.id,
    documentRef: doc.ref,
    documentRevision: doc.revision,
    employeeId: doc.employeeId,
    ip: ctx.ip,
  });
}

export async function listAssetUsage(ctx: Ctx, db: Tx, limit = 200) {
  assertCan(ctx, "official_assets.manage");
  return db
    .select({ u: assetUsageLog, userName: users.displayName, userEmail: users.email, employeeName: employees.fullName, employeeCode: employees.employeeCode })
    .from(assetUsageLog)
    .leftJoin(users, eq(users.id, assetUsageLog.userId))
    .leftJoin(employees, eq(employees.id, assetUsageLog.employeeId))
    .orderBy(desc(assetUsageLog.createdAt))
    .limit(limit);
}
