import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Player records Management marked "not the same child". Nullable column only; safe to run twice. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "participants" ADD COLUMN IF NOT EXISTS "distinct_from" jsonb;`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "participants" DROP COLUMN IF EXISTS "distinct_from";`)
}
