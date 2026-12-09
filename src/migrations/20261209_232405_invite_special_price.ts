import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Special price per tournament invite (e.g. a player coming to only some days). Idempotent. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_invites" ADD COLUMN IF NOT EXISTS "price" numeric;
  ALTER TABLE "tournament_invites" ADD COLUMN IF NOT EXISTS "price_note" varchar;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_invites" DROP COLUMN IF EXISTS "price";
  ALTER TABLE "tournament_invites" DROP COLUMN IF EXISTS "price_note";`)
}
