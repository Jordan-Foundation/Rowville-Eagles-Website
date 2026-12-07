import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Fixtures: optional finish time and round; users: private calendar link token. Nullable columns only; safe to run twice. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "teams_fixtures" ADD COLUMN IF NOT EXISTS "ends_at" timestamp(3) with time zone;
  ALTER TABLE "teams_fixtures" ADD COLUMN IF NOT EXISTS "round" varchar;
  ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "calendar_token" varchar;
  CREATE INDEX IF NOT EXISTS "users_calendar_token_idx" ON "users" USING btree ("calendar_token");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP INDEX IF EXISTS "users_calendar_token_idx";
  ALTER TABLE "teams_fixtures" DROP COLUMN IF EXISTS "ends_at";
  ALTER TABLE "teams_fixtures" DROP COLUMN IF EXISTS "round";
  ALTER TABLE "users" DROP COLUMN IF EXISTS "calendar_token";`)
}
