import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_message_log_status" ADD VALUE IF NOT EXISTS 'delivered';
  ALTER TYPE "public"."enum_message_log_status" ADD VALUE IF NOT EXISTS 'opened';
  ALTER TYPE "public"."enum_message_log_status" ADD VALUE IF NOT EXISTS 'delayed';
  ALTER TYPE "public"."enum_message_log_status" ADD VALUE IF NOT EXISTS 'bounced';
  ALTER TYPE "public"."enum_message_log_status" ADD VALUE IF NOT EXISTS 'complained';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "message_log" ALTER COLUMN "status" SET DATA TYPE text;
  UPDATE "message_log" SET "status" = 'sent' WHERE "status" IN ('delivered', 'opened', 'delayed');
  UPDATE "message_log" SET "status" = 'failed' WHERE "status" IN ('bounced', 'complained');
  DROP TYPE "public"."enum_message_log_status";
  CREATE TYPE "public"."enum_message_log_status" AS ENUM('sent', 'failed', 'not-configured', 'skipped-opted-out', 'received', 'answered', 'missed', 'voicemail');
  ALTER TABLE "message_log" ALTER COLUMN "status" SET DATA TYPE "public"."enum_message_log_status" USING "status"::"public"."enum_message_log_status";`)
}
