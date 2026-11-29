import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_trial_notes_rating" AS ENUM('1', '2', '3');
  CREATE TABLE "trial_notes" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"entry_id" integer NOT NULL,
  	"author_id" integer NOT NULL,
  	"rating" "enum_trial_notes_rating",
  	"note" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "trial_notes" ADD CONSTRAINT "trial_notes_entry_id_selection_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."selection_entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_notes" ADD CONSTRAINT "trial_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "trial_notes_entry_idx" ON "trial_notes" USING btree ("entry_id");
  CREATE INDEX "trial_notes_author_idx" ON "trial_notes" USING btree ("author_id");
  CREATE INDEX "trial_notes_updated_at_idx" ON "trial_notes" USING btree ("updated_at");
  CREATE INDEX "trial_notes_created_at_idx" ON "trial_notes" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE IF EXISTS "trial_notes" CASCADE;
  DROP TYPE IF EXISTS "public"."enum_trial_notes_rating";`)
}
