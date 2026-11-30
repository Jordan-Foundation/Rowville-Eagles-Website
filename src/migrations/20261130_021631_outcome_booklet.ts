import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "documents" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar NOT NULL,
  	"_objectkey" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"url" varchar,
  	"thumbnail_u_r_l" varchar,
  	"filename" varchar,
  	"mime_type" varchar,
  	"filesize" numeric,
  	"width" numeric,
  	"height" numeric,
  	"focal_x" numeric,
  	"focal_y" numeric
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "documents_id" integer;
  ALTER TABLE "trial_settings" ADD COLUMN "booklet_id" integer;
  ALTER TABLE "trial_settings" ADD COLUMN "booklet_note" varchar DEFAULT 'We’ve attached our program booklet — it explains how the season, training and our player pathway work. Have a read before you complete registration.';
  CREATE INDEX "documents_updated_at_idx" ON "documents" USING btree ("updated_at");
  CREATE INDEX "documents_created_at_idx" ON "documents" USING btree ("created_at");
  CREATE UNIQUE INDEX "documents_filename_idx" ON "documents" USING btree ("filename");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_documents_fk" FOREIGN KEY ("documents_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trial_settings" ADD CONSTRAINT "trial_settings_booklet_id_documents_id_fk" FOREIGN KEY ("booklet_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_documents_id_idx" ON "payload_locked_documents_rels" USING btree ("documents_id");
  CREATE INDEX "trial_settings_booklet_idx" ON "trial_settings" USING btree ("booklet_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "trial_settings" DROP CONSTRAINT IF EXISTS "trial_settings_booklet_id_documents_id_fk";
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_documents_fk";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_documents_id_idx";
  DROP INDEX IF EXISTS "trial_settings_booklet_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "documents_id";
  ALTER TABLE "trial_settings" DROP COLUMN IF EXISTS "booklet_id";
  ALTER TABLE "trial_settings" DROP COLUMN IF EXISTS "booklet_note";
  DROP TABLE IF EXISTS "documents" CASCADE;`)
}
