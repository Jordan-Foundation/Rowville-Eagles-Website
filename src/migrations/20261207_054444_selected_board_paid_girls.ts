import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Selected board: girls-only teams, and when Management last sent a payment reminder. Safe to run twice. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "squads" ADD COLUMN IF NOT EXISTS "girls_only" boolean;
  ALTER TABLE "selection_entries" ADD COLUMN IF NOT EXISTS "reminded_at" timestamp(3) with time zone;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "squads" DROP COLUMN IF EXISTS "girls_only";
  ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "reminded_at";`)
}
