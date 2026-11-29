import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'


const FULL =
  'Hi {parent},\n\nThank you for reaching out. We’re pleased to let you know the club will cover {player}’s registration in full — there’s nothing to pay.\n\n{player} is all set for the season. We’ll be in touch soon with shirt numbers, team details and your coach.\n\nThis stays between you and the club’s directors. If you have any questions, just reply to this email.'
const PARTIAL =
  'Hi {parent},\n\nThank you for reaching out. The club will cover {covered} of {player}’s registration, leaving {remaining} to pay.\n\nYou can pay the rest in one go, or spread it into smaller automatic payments with a payment plan — both are on the registration page.\n\nThis stays between you and the club’s directors. If you have any questions, just reply to this email.'
const DECLINED =
  'Hi {parent},\n\nThank you for reaching out, and for telling us a little about your situation. We’re not able to offer a scholarship this time, and we’re sorry we can’t do more.\n\nIf it would help, you can spread the registration into smaller automatic payments with a payment plan — the option is on the registration page.\n\nThis stays between you and the club’s directors. If you have any questions, just reply to this email.'
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_payment_plans_instalments_status" AS ENUM('scheduled', 'paid', 'failed', 'overdue', 'cancelled');
  CREATE TYPE "public"."enum_payment_plans_instalments_paid_via" AS ENUM('card', 'payoff', 'manual', 'checkout');
  CREATE TYPE "public"."enum_payment_plans_frequency" AS ENUM('monthly', 'fortnightly');
  CREATE TYPE "public"."enum_payment_plans_status" AS ENUM('active', 'overdue', 'completed', 'paused', 'cancelled');
  CREATE TYPE "public"."enum_scholarship_applications_support_level" AS ENUM('full', 'part', 'unsure');
  CREATE TYPE "public"."enum_scholarship_applications_wants_plan" AS ENUM('yes', 'no');
  CREATE TYPE "public"."enum_scholarship_applications_status" AS ENUM('new', 'approved_full', 'approved_partial', 'declined');
  CREATE TYPE "public"."enum_bookings_plan_frequency" AS ENUM('monthly', 'fortnightly');
  CREATE TABLE "payment_plans_instalments" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"n" numeric NOT NULL,
  	"due_at" timestamp(3) with time zone NOT NULL,
  	"amount" numeric NOT NULL,
  	"status" "enum_payment_plans_instalments_status" DEFAULT 'scheduled' NOT NULL,
  	"attempts" numeric DEFAULT 0,
  	"next_attempt_at" timestamp(3) with time zone,
  	"paid_at" timestamp(3) with time zone,
  	"paid_via" "enum_payment_plans_instalments_paid_via",
  	"payment_intent_id" varchar,
  	"last_error" varchar
  );
  
  CREATE TABLE "payment_plans" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"entry_id" integer NOT NULL,
  	"booking_id" integer,
  	"account_id" integer,
  	"player_name" varchar,
  	"contact_email" varchar,
  	"program" varchar,
  	"total" numeric NOT NULL,
  	"frequency" "enum_payment_plans_frequency" NOT NULL,
  	"status" "enum_payment_plans_status" DEFAULT 'active' NOT NULL,
  	"failed_email_at" timestamp(3) with time zone,
  	"overdue_notified_at" timestamp(3) with time zone,
  	"completed_at" timestamp(3) with time zone,
  	"stripe_customer_id" varchar,
  	"stripe_payment_method_id" varchar,
  	"token" varchar,
  	"test_fail_next" numeric,
  	"test_fail_code" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "scholarship_applications" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"reference" varchar,
  	"entry_id" integer NOT NULL,
  	"account_id" integer,
  	"parent_name" varchar,
  	"email" varchar,
  	"mobile" varchar,
  	"players" varchar,
  	"support_level" "enum_scholarship_applications_support_level" NOT NULL,
  	"situation" varchar,
  	"wants_plan" "enum_scholarship_applications_wants_plan",
  	"other" varchar,
  	"fee" numeric,
  	"status" "enum_scholarship_applications_status" DEFAULT 'new' NOT NULL,
  	"amount_approved" numeric,
  	"private_notes" varchar,
  	"decided_by_id" integer,
  	"decided_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "scholarship_credits" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"entry_id" integer NOT NULL,
  	"application_id" integer,
  	"booking_id" integer,
  	"amount" numeric NOT NULL,
  	"season" numeric,
  	"created_by_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "scholarship_settings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"fund" numeric,
  	"full_subject" varchar DEFAULT 'Good news about {player}’s registration',
  	"full_body" varchar,
  	"partial_subject" varchar DEFAULT 'About {player}’s registration',
  	"partial_body" varchar,
  	"declined_subject" varchar DEFAULT 'About {player}’s registration',
  	"declined_body" varchar,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  ALTER TABLE "selection_entries" ADD COLUMN "plan_overdue" boolean;
  ALTER TABLE "selection_entries" ADD COLUMN "held_for_review" boolean;
  ALTER TABLE "selection_entries" ADD COLUMN "scholarship_credit" numeric;
  ALTER TABLE "bookings" ADD COLUMN "plan_frequency" "enum_bookings_plan_frequency";
  ALTER TABLE "bookings" ADD COLUMN "payment_plan_id" integer;
  ALTER TABLE "bookings" ADD COLUMN "plan_total" numeric;
  ALTER TABLE "bookings" ADD COLUMN "scholarship_applied" boolean;
  ALTER TABLE "users" ADD COLUMN "can_see_scholarships" boolean DEFAULT false;
  ALTER TABLE "finance_settings" ADD COLUMN "assistance_plan_months" numeric DEFAULT 3;
  ALTER TABLE "finance_settings" ADD COLUMN "assistance_monthly_count" numeric DEFAULT 3;
  ALTER TABLE "finance_settings" ADD COLUMN "assistance_fortnightly_count" numeric DEFAULT 6;
  ALTER TABLE "finance_settings" ADD COLUMN "assistance_review_timeframe" varchar DEFAULT 'within a few days';
  ALTER TABLE "payment_plans_instalments" ADD CONSTRAINT "payment_plans_instalments_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."payment_plans"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_entry_id_selection_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."selection_entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_applications" ADD CONSTRAINT "scholarship_applications_entry_id_selection_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."selection_entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_applications" ADD CONSTRAINT "scholarship_applications_account_id_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_applications" ADD CONSTRAINT "scholarship_applications_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_credits" ADD CONSTRAINT "scholarship_credits_entry_id_selection_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."selection_entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_credits" ADD CONSTRAINT "scholarship_credits_application_id_scholarship_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."scholarship_applications"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_credits" ADD CONSTRAINT "scholarship_credits_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "scholarship_credits" ADD CONSTRAINT "scholarship_credits_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "payment_plans_instalments_order_idx" ON "payment_plans_instalments" USING btree ("_order");
  CREATE INDEX "payment_plans_instalments_parent_id_idx" ON "payment_plans_instalments" USING btree ("_parent_id");
  CREATE INDEX "payment_plans_entry_idx" ON "payment_plans" USING btree ("entry_id");
  CREATE INDEX "payment_plans_booking_idx" ON "payment_plans" USING btree ("booking_id");
  CREATE INDEX "payment_plans_account_idx" ON "payment_plans" USING btree ("account_id");
  CREATE INDEX "payment_plans_status_idx" ON "payment_plans" USING btree ("status");
  CREATE INDEX "payment_plans_token_idx" ON "payment_plans" USING btree ("token");
  CREATE INDEX "payment_plans_updated_at_idx" ON "payment_plans" USING btree ("updated_at");
  CREATE INDEX "payment_plans_created_at_idx" ON "payment_plans" USING btree ("created_at");
  CREATE INDEX "scholarship_applications_reference_idx" ON "scholarship_applications" USING btree ("reference");
  CREATE INDEX "scholarship_applications_entry_idx" ON "scholarship_applications" USING btree ("entry_id");
  CREATE INDEX "scholarship_applications_account_idx" ON "scholarship_applications" USING btree ("account_id");
  CREATE INDEX "scholarship_applications_status_idx" ON "scholarship_applications" USING btree ("status");
  CREATE INDEX "scholarship_applications_decided_by_idx" ON "scholarship_applications" USING btree ("decided_by_id");
  CREATE INDEX "scholarship_applications_updated_at_idx" ON "scholarship_applications" USING btree ("updated_at");
  CREATE INDEX "scholarship_applications_created_at_idx" ON "scholarship_applications" USING btree ("created_at");
  CREATE INDEX "scholarship_credits_entry_idx" ON "scholarship_credits" USING btree ("entry_id");
  CREATE INDEX "scholarship_credits_application_idx" ON "scholarship_credits" USING btree ("application_id");
  CREATE INDEX "scholarship_credits_booking_idx" ON "scholarship_credits" USING btree ("booking_id");
  CREATE INDEX "scholarship_credits_season_idx" ON "scholarship_credits" USING btree ("season");
  CREATE INDEX "scholarship_credits_created_by_idx" ON "scholarship_credits" USING btree ("created_by_id");
  CREATE INDEX "scholarship_credits_updated_at_idx" ON "scholarship_credits" USING btree ("updated_at");
  CREATE INDEX "scholarship_credits_created_at_idx" ON "scholarship_credits" USING btree ("created_at");
  ALTER TABLE "bookings" ADD CONSTRAINT "bookings_payment_plan_id_payment_plans_id_fk" FOREIGN KEY ("payment_plan_id") REFERENCES "public"."payment_plans"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "bookings_payment_plan_idx" ON "bookings" USING btree ("payment_plan_id");`)
  for (const [col, text] of [['full_body', FULL], ['partial_body', PARTIAL], ['declined_body', DECLINED]] as const) {
    await db.execute(sql.raw(`ALTER TABLE "scholarship_settings" ALTER COLUMN "${col}" SET DEFAULT ${literal(text)}`))
  }
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE IF EXISTS "payment_plans_instalments" CASCADE;
  DROP TABLE IF EXISTS "payment_plans" CASCADE;
  DROP TABLE IF EXISTS "scholarship_applications" CASCADE;
  DROP TABLE IF EXISTS "scholarship_credits" CASCADE;
  DROP TABLE IF EXISTS "scholarship_settings" CASCADE;
  ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_payment_plan_id_payment_plans_id_fk";
  
  DROP INDEX IF EXISTS "bookings_payment_plan_idx";
  ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "plan_overdue";
  ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "held_for_review";
  ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "scholarship_credit";
  ALTER TABLE "bookings" DROP COLUMN IF EXISTS "plan_frequency";
  ALTER TABLE "bookings" DROP COLUMN IF EXISTS "payment_plan_id";
  ALTER TABLE "bookings" DROP COLUMN IF EXISTS "plan_total";
  ALTER TABLE "bookings" DROP COLUMN IF EXISTS "scholarship_applied";
  ALTER TABLE "users" DROP COLUMN IF EXISTS "can_see_scholarships";
  ALTER TABLE "finance_settings" DROP COLUMN IF EXISTS "assistance_plan_months";
  ALTER TABLE "finance_settings" DROP COLUMN IF EXISTS "assistance_monthly_count";
  ALTER TABLE "finance_settings" DROP COLUMN IF EXISTS "assistance_fortnightly_count";
  ALTER TABLE "finance_settings" DROP COLUMN IF EXISTS "assistance_review_timeframe";
  DROP TYPE IF EXISTS "public"."enum_payment_plans_instalments_status";
  DROP TYPE IF EXISTS "public"."enum_payment_plans_instalments_paid_via";
  DROP TYPE IF EXISTS "public"."enum_payment_plans_frequency";
  DROP TYPE IF EXISTS "public"."enum_payment_plans_status";
  DROP TYPE IF EXISTS "public"."enum_scholarship_applications_support_level";
  DROP TYPE IF EXISTS "public"."enum_scholarship_applications_wants_plan";
  DROP TYPE IF EXISTS "public"."enum_scholarship_applications_status";
  DROP TYPE IF EXISTS "public"."enum_bookings_plan_frequency";`)
}
