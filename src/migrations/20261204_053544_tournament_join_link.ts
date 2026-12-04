import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Tournament squads: a join link (shareable with a group) that can be turned on and off. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_squads" ADD COLUMN IF NOT EXISTS "join_open" boolean DEFAULT false;
  ALTER TABLE "tournament_squads" ADD COLUMN IF NOT EXISTS "join_token" varchar;
  CREATE UNIQUE INDEX IF NOT EXISTS "tournament_squads_join_token_idx" ON "tournament_squads" USING btree ("join_token");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP INDEX IF EXISTS "tournament_squads_join_token_idx";
  ALTER TABLE "tournament_squads" DROP COLUMN IF EXISTS "join_open";
  ALTER TABLE "tournament_squads" DROP COLUMN IF EXISTS "join_token";`)
}
