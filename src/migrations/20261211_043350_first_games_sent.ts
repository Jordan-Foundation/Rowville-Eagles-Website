import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** When a tournament team's first games were sent to families, and to whom. Idempotent. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_squads" ADD COLUMN IF NOT EXISTS "first_games_sent_at" timestamp(3) with time zone;
  ALTER TABLE "tournament_squads" ADD COLUMN IF NOT EXISTS "first_games_sent" varchar;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_squads" DROP COLUMN IF EXISTS "first_games_sent_at";
  ALTER TABLE "tournament_squads" DROP COLUMN IF EXISTS "first_games_sent";`)
}
