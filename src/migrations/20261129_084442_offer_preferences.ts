import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Training nights / game day are now asked when the family accepts the place (offer email wording updated), plus a
// one-off reminder for families who haven't answered.
const NEW_BODY =
  'Congratulations {parent} — after trials we’d love {player} to join {program} in the {ageGroup}.\n\nNext steps:\n1. Use the button below by {deadline} to accept the place: tell us your preferred training nights and game day (or that you’re happy with either), then complete registration and payment.\n2. Pick {player}’s shirt number.\n3. Once teams are finalised, we’ll email you {player}’s team, coach, training times and game day.'
const OLD_BODY =
  'Congratulations {parent} — after trials we’d love {player} to join {program} in the {ageGroup}.\n\nNext steps:\n1. Complete registration and payment using the button below by {deadline} to accept the place.\n2. Pick {player}’s shirt number and tell us your preferred training nights and game day.\n3. Once teams are finalised, we’ll email you {player}’s team, coach, training times and game day.'
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(`ALTER TABLE "selection_rounds" ALTER COLUMN "templates_successful_body" SET DEFAULT ${literal(NEW_BODY)}`))
  await db.execute(sql`ALTER TABLE "selection_entries" ADD COLUMN IF NOT EXISTS "prefs_reminded_at" timestamp(3) with time zone`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql.raw(`ALTER TABLE "selection_rounds" ALTER COLUMN "templates_successful_body" SET DEFAULT ${literal(OLD_BODY)}`))
  await db.execute(sql`ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "prefs_reminded_at"`)
}
