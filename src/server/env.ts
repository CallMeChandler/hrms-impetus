import "server-only";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional().default(""),
  PGLITE_DIR: z.string().default("./.data/pglite"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  FILE_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, {
    message: "FILE_ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)",
  }),
  CRON_SECRET: z.string().optional().default(""),
  STORAGE_DIR: z.string().default("./storage"),
  /** "local" (STORAGE_DIR on disk) or "blob" (private Vercel Blob). Empty: blob when a Blob token is set. */
  STORAGE_DRIVER: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["local", "blob"]).optional()),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASSWORD: z.string().optional().default(""),
  MAIL_FROM: z.string().default("Impetus Research HR <jobs@impetus-research.com>"),
  DEV_LOG_OTP: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  HOLIDAY_SEED_FILE: z.string().default("./seed-data/LIST OF HOLIDAYS _2027.xlsx"),
  OFFICIAL_ASSET_SEED_DIR: z.string().default("./private/official-assets"),
  /** Development only: let the worker send queued email (salary slips, notices). Off by default so test data never emails real inboxes. */
  DEV_SEND_QUEUED_MAIL: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  DISABLE_BACKGROUND_WORKER: z
    .string()
    .optional()
    .transform((v) => v === "true"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export const isProd = () => env().NODE_ENV === "production";
export const smtpConfigured = () => Boolean(env().SMTP_HOST && env().SMTP_USER && env().SMTP_PASSWORD);
