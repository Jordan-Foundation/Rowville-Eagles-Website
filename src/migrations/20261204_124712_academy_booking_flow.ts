import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_academy_registrations_year_pick" AS ENUM('waiting', 'picked', 'auto', 'to-place');
  CREATE TYPE "public"."enum_programs_per_week" AS ENUM('1-2', '1');
  CREATE TABLE "academy_notify" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"email" varchar NOT NULL,
  	"program_id" integer,
  	"notified_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "academy_registrations" ADD COLUMN "year_pick" "enum_academy_registrations_year_pick";
  ALTER TABLE "academy_registrations" ADD COLUMN "pick_opened_at" timestamp(3) with time zone;
  ALTER TABLE "academy_registrations" ADD COLUMN "pick_reminded_at" timestamp(3) with time zone;
  ALTER TABLE "programs" ADD COLUMN "per_week" "enum_programs_per_week" DEFAULT '1-2';
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "academy_notify_id" integer;
  ALTER TABLE "academy_notify" ADD CONSTRAINT "academy_notify_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "academy_notify_email_idx" ON "academy_notify" USING btree ("email");
  CREATE INDEX "academy_notify_program_idx" ON "academy_notify" USING btree ("program_id");
  CREATE INDEX "academy_notify_updated_at_idx" ON "academy_notify" USING btree ("updated_at");
  CREATE INDEX "academy_notify_created_at_idx" ON "academy_notify" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_academy_notify_fk" FOREIGN KEY ("academy_notify_id") REFERENCES "public"."academy_notify"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "academy_registrations_year_pick_idx" ON "academy_registrations" USING btree ("year_pick");
  CREATE INDEX "payload_locked_documents_rels_academy_notify_id_idx" ON "payload_locked_documents_rels" USING btree ("academy_notify_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_academy_notify_fk";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_academy_notify_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "academy_notify_id";
  DROP TABLE IF EXISTS "academy_notify" CASCADE;
  DROP INDEX IF EXISTS "academy_registrations_year_pick_idx";
  ALTER TABLE "academy_registrations" DROP COLUMN IF EXISTS "year_pick";
  ALTER TABLE "academy_registrations" DROP COLUMN IF EXISTS "pick_opened_at";
  ALTER TABLE "academy_registrations" DROP COLUMN IF EXISTS "pick_reminded_at";
  ALTER TABLE "programs" DROP COLUMN IF EXISTS "per_week";
  DROP TYPE IF EXISTS "public"."enum_academy_registrations_year_pick";
  DROP TYPE IF EXISTS "public"."enum_programs_per_week";`)
}
