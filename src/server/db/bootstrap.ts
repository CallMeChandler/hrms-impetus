import "server-only";
import path from "node:path";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import type { DB, Tx } from ".";
import * as s from "./schema";
import {
  DEFAULT_DOCUMENT_TEMPLATES,
  DEFAULT_EMPLOYMENT_TYPES,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_LEAVE_TYPES,
  DEFAULT_OFFBOARDING_ITEMS,
  DEFAULT_ONBOARDING_ITEMS,
  REFERENCE_SLIP_DEDUCTIONS,
  REFERENCE_SLIP_EARNINGS,
} from "./defaults";
import { DEFAULT_ROLE_PERMISSIONS, SUPERADMIN_EMAILS } from "@/lib/permissions";
import { env } from "../env";

const BOOTSTRAP_KEY = "system.bootstrap";

async function done(db: Tx, step: string) {
  const row = await db.query.settings.findFirst({ where: eq(s.settings.key, BOOTSTRAP_KEY) });
  return Boolean((row?.value as Record<string, boolean> | undefined)?.[step]);
}

async function mark(db: Tx, step: string) {
  const row = await db.query.settings.findFirst({ where: eq(s.settings.key, BOOTSTRAP_KEY) });
  const value = { ...((row?.value as object) ?? {}), [step]: true };
  await db
    .insert(s.settings)
    .values({ key: BOOTSTRAP_KEY, value })
    .onConflictDoUpdate({ target: s.settings.key, set: { value, updatedAt: new Date() } });
}

/**
 * Idempotent first-run setup. Each step runs once; later edits made in the portal are never
 * overwritten. Contains configuration only: no employee records are created here.
 */
export async function bootstrap(db: DB) {
  await db.transaction(async (tx) => {
    // Serialise concurrent bootstraps across instances.
    await tx.execute(sql`select pg_advisory_xact_lock(724501)`);

    if (!(await done(tx, "branches"))) {
      await tx
        .insert(s.branches)
        .values([
          {
            code: "DEL",
            name: "Delhi",
            city: "New Delhi",
            address: "#340, 3rd Floor, Block B, Sector 19, Dwarka, New Delhi - 110075",
          },
          // The Bengaluru address wasn't supplied; HR can add it in Settings › Branches.
          { code: "BLR", name: "Bengaluru", city: "Bengaluru", address: null },
        ])
        .onConflictDoNothing();
      await mark(tx, "branches");
    }

    if (!(await done(tx, "roles"))) {
      for (const [key, def] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
        const [role] = await tx
          .insert(s.roles)
          .values({ key, name: def.name, description: def.description, isSystem: true })
          .onConflictDoNothing()
          .returning();
        if (role && def.permissions.length) {
          await tx.insert(s.rolePermissions).values(def.permissions.map((permission) => ({ roleId: role.id, permission })));
        }
      }
      await mark(tx, "roles");
    }

    if (!(await done(tx, "superadmins"))) {
      const names: Record<string, string> = {
        "aakarsh0324@gmail.com": "Aakarsh",
        "admin@impetus-research.com": "Impetus Admin",
      };
      for (const email of SUPERADMIN_EMAILS) {
        await tx.insert(s.users).values({ email, displayName: names[email] ?? email }).onConflictDoNothing();
      }
      await mark(tx, "superadmins");
    }

    if (!(await done(tx, "lookups"))) {
      await tx.insert(s.employmentTypes).values(DEFAULT_EMPLOYMENT_TYPES.map((name) => ({ name }))).onConflictDoNothing();
      // Taken from the reference salary slip (designation "Manager-Operations").
      await tx.insert(s.departments).values({ name: "Operations" }).onConflictDoNothing();
      await tx.insert(s.designations).values({ name: "Manager-Operations" }).onConflictDoNothing();
      await tx
        .insert(s.expenseCategories)
        .values(DEFAULT_EXPENSE_CATEGORIES.map((name, i) => ({ name, sortOrder: i })))
        .onConflictDoNothing();
      await tx
        .insert(s.leaveTypes)
        .values(DEFAULT_LEAVE_TYPES.map((t, i) => ({ ...t, sortOrder: i, annualAllocation: "0" })))
        .onConflictDoNothing();
      await mark(tx, "lookups");
    }

    if (!(await done(tx, "templates"))) {
      await tx.insert(s.salaryTemplates).values({
        name: "Reference slip format",
        earnings: REFERENCE_SLIP_EARNINGS,
        deductions: REFERENCE_SLIP_DEDUCTIONS,
      });
      for (const t of DEFAULT_DOCUMENT_TEMPLATES) {
        const [tpl] = await tx.insert(s.documentTemplates).values({ ...t, signatoryTitle: "Authorised Signatory" }).returning();
        await tx.insert(s.documentTemplateVersions).values({ templateId: tpl.id, version: 1, name: t.name, subject: t.subject, body: t.body });
      }
      await tx.insert(s.checklistTemplates).values([
        { kind: "onboarding", name: "Standard onboarding", items: DEFAULT_ONBOARDING_ITEMS },
        { kind: "offboarding", name: "Standard offboarding", items: DEFAULT_OFFBOARDING_ITEMS },
      ]);
      await mark(tx, "templates");
    }
  });

  // File-based steps run outside the lock transaction (they're idempotent on their own).
  if (!(await done(db, "holidays"))) {
    const file = path.resolve(env().HOLIDAY_SEED_FILE);
    if (existsSync(file)) {
      const { importHolidaySeed } = await import("../services/holidays");
      const report = await importHolidaySeed(db, await readFile(file));
      console.info(`[bootstrap] holidays imported: ${report.imported}, skipped: ${report.skipped.length}`);
      for (const sk of report.skipped) console.info(`[bootstrap]   skipped ${sk}`);
      await mark(db, "holidays");
    } else {
      console.warn(`[bootstrap] holiday seed file not found at ${file}; import it from Holidays › Import.`);
    }
  }

  if (!(await done(db, "official_assets"))) {
    const dir = path.resolve(env().OFFICIAL_ASSET_SEED_DIR);
    const stamp = path.join(dir, "stamp.png");
    const signature = path.join(dir, "signature.png");
    if (existsSync(stamp) && existsSync(signature)) {
      const { seedOfficialAsset } = await import("../services/official-assets");
      await seedOfficialAsset(db, "stamp", await readFile(stamp), "Company stamp (New Delhi), from the Feb–Jul 2026 salary slips");
      await seedOfficialAsset(db, "signature", await readFile(signature), "Authorised signatory, from the Feb–Jul 2026 salary slips");
      await mark(db, "official_assets");
      console.info("[bootstrap] official stamp and signature stored in private encrypted storage.");
    } else {
      console.warn("[bootstrap] official stamp/signature not found; a Superadmin can upload them in Settings › Stamp & signature.");
    }
  }
}
