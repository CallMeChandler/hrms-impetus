import "server-only";
import { eq } from "drizzle-orm";
import type { Tx } from "../db";
import { settings } from "../db/schema";
import { COMPANY_DEFAULTS, DEFAULT_MODULES } from "../db/defaults";

export const SETTING_DEFAULTS = {
  company: COMPANY_DEFAULTS,
  modules: DEFAULT_MODULES,
  mail: {
    /** Email employees a copy of their salary slip when it is published. */
    emailSalarySlipOnPublish: false,
    /** Send event notifications (leave, expenses, …) by email in addition to in-app. */
    emailNotifications: true,
  },
  leave: {
    /** Let reporting managers approve leave for their direct reports. */
    managerCanApprove: false,
  },
  attendance: {
    allowWorkFromHome: true,
    /** Allow employees to check in from the portal (self-service). */
    selfCheckIn: true,
  },
  documents: {
    /** Print the company logo on salary slips. The reference slip has no logo, so this is off. */
    salarySlipLogo: false,
  },
};

export type Settings = typeof SETTING_DEFAULTS;
export type SettingKey = keyof Settings;

export async function getSetting<K extends SettingKey>(db: Tx, key: K): Promise<Settings[K]> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  return { ...SETTING_DEFAULTS[key], ...((row?.value as object) ?? {}) } as Settings[K];
}

export async function getAllSettings(db: Tx): Promise<Settings> {
  const rows = await db.select().from(settings);
  const out = structuredClone(SETTING_DEFAULTS) as Record<string, unknown>;
  for (const r of rows) {
    if (r.key in out) out[r.key] = { ...(out[r.key] as object), ...(r.value as object) };
  }
  return out as Settings;
}

export async function putSetting<K extends SettingKey>(db: Tx, key: K, value: Settings[K], userId: string | null) {
  await db
    .insert(settings)
    .values({ key, value, updatedBy: userId })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedBy: userId, updatedAt: new Date() } });
}
