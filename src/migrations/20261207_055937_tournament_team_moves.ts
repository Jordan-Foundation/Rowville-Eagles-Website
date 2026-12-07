import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Tournament teams: deleted teams (kept for their old invites) and a note when a place has no extra charge. Safe to run twice. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_squads" ADD COLUMN IF NOT EXISTS "removed_at" timestamp(3) with time zone;
  ALTER TABLE "tournament_invites" ADD COLUMN IF NOT EXISTS "fee_note" varchar;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_squads" DROP COLUMN IF EXISTS "removed_at";
  ALTER TABLE "tournament_invites" DROP COLUMN IF EXISTS "fee_note";`)
}
