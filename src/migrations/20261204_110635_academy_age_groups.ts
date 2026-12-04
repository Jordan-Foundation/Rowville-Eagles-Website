import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   -- New pricing option "age-groups": rebuild the enum (a value added with ADD VALUE can't be used in the same transaction)
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" DROP DEFAULT;
  ALTER TYPE "public"."enum_programs_pricing_mode" RENAME TO "enum_programs_pricing_mode_old";
  CREATE TYPE "public"."enum_programs_pricing_mode" AS ENUM('per-session', 'per-term', 'age-groups');
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" SET DATA TYPE "public"."enum_programs_pricing_mode" USING "pricing_mode"::text::"public"."enum_programs_pricing_mode";
  DROP TYPE "public"."enum_programs_pricing_mode_old";
  CREATE TABLE "programs_age_groups" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"label" varchar,
  	"key" varchar,
  	"price1" numeric,
  	"price2" numeric
  );
  
  CREATE TABLE "programs_no_session_dates" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"date" timestamp(3) with time zone,
  	"reason" varchar
  );
  
  CREATE TABLE "programs_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" SET DEFAULT 'age-groups';
  ALTER TABLE "academy_term_slots" ADD COLUMN "age_group" varchar;
  ALTER TABLE "academy_registrations" ADD COLUMN "price_per_session" numeric;
  ALTER TABLE "academy_registrations" ADD COLUMN "session_count" numeric;
  ALTER TABLE "academy_registrations" ADD COLUMN "age_group" varchar;
  ALTER TABLE "programs_age_groups" ADD CONSTRAINT "programs_age_groups_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "programs_no_session_dates" ADD CONSTRAINT "programs_no_session_dates_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "programs_texts" ADD CONSTRAINT "programs_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "programs_age_groups_order_idx" ON "programs_age_groups" USING btree ("_order");
  CREATE INDEX "programs_age_groups_parent_id_idx" ON "programs_age_groups" USING btree ("_parent_id");
  CREATE INDEX "programs_no_session_dates_order_idx" ON "programs_no_session_dates" USING btree ("_order");
  CREATE INDEX "programs_no_session_dates_parent_id_idx" ON "programs_no_session_dates" USING btree ("_parent_id");
  CREATE INDEX "programs_texts_order_parent" ON "programs_texts" USING btree ("order","parent_id");
  CREATE INDEX "academy_term_slots_age_group_idx" ON "academy_term_slots" USING btree ("age_group");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE IF EXISTS "programs_age_groups" CASCADE;
  DROP TABLE IF EXISTS "programs_no_session_dates" CASCADE;
  DROP TABLE IF EXISTS "programs_texts" CASCADE;
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" SET DATA TYPE text;
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" SET DEFAULT 'per-session'::text;
  -- Terms priced by age group go back to per session (their 1-a-week price stays in price_per_session)
  UPDATE "programs" SET "pricing_mode" = 'per-session' WHERE "pricing_mode" = 'age-groups';
  DROP TYPE "public"."enum_programs_pricing_mode";
  CREATE TYPE "public"."enum_programs_pricing_mode" AS ENUM('per-session', 'per-term');
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" SET DEFAULT 'per-session'::"public"."enum_programs_pricing_mode";
  ALTER TABLE "programs" ALTER COLUMN "pricing_mode" SET DATA TYPE "public"."enum_programs_pricing_mode" USING "pricing_mode"::"public"."enum_programs_pricing_mode";
  DROP INDEX IF EXISTS "academy_term_slots_age_group_idx";
  ALTER TABLE "academy_term_slots" DROP COLUMN IF EXISTS "age_group";
  ALTER TABLE "academy_registrations" DROP COLUMN IF EXISTS "price_per_session";
  ALTER TABLE "academy_registrations" DROP COLUMN IF EXISTS "session_count";
  ALTER TABLE "academy_registrations" DROP COLUMN IF EXISTS "age_group";`)
}
