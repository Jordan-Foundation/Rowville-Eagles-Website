import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'


const ATTENDED =
  'Hi {{parent_first_name}},\n\nThanks for bringing {{player_names}} along to the {{group_name}} Rowville Eagles trials. It was great to see everyone out there giving it their best.\n\n**What happens next**\n1. All of our coaches meet to talk through every player who trialled and decide on squads.\n2. Every family will hear from us on **{{decision_date}}** with the outcome.\n3. If {{player_names}} is offered a spot, that email will include a link to accept and pay registration in the portal. Once teams are finalised, you’ll get an email introducing your coach.\n\nAll families hear back on the same day, so please don’t worry if you don’t hear from us before then.\n\nAny questions in the meantime, just reply to this email or call/text {{club_phone}}.\n\nThanks again,\nJordan, Lachlan and the Foundation Football team'
const MISSED =
  'Hi {{parent_first_name}},\n\nWe noticed {{player_names}} wasn’t able to make it to the {{group_name}} Rowville Eagles trials. No problem at all — we’d just like to know if you’re still interested in joining.\n\n{{buttons}}\n\nIf something came up or you have any questions, just reply to this email or call/text {{club_phone}}.\n\nHope to see you soon,\nJordan, Lachlan and the Foundation Football team'
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_trial_groups_post_trial_status" AS ENUM('waiting', 'queued', 'held', 'sent');
  CREATE TYPE "public"."enum_trial_groups_outcomes_status" AS ENUM('waiting', 'held', 'released');
  CREATE TYPE "public"."enum_trial_followups_kind" AS ENUM('attended', 'missed');
  CREATE TYPE "public"."enum_trial_followups_response" AS ENUM('yes', 'no', 'none');
  CREATE TYPE "public"."enum_trial_followups_reason" AS ENUM('Playing at another club', 'Trial times didn’t suit', 'Too far away', 'Cost', 'Changed our mind about football', 'Other');
  CREATE TYPE "public"."enum_trial_settings_reminders_off" AS ENUM('done', 'meeting-set', 'meeting-eve', 'due-2', 'due-0', 'overdue', 'x-day');
  CREATE TABLE "trial_groups" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"round_id" integer NOT NULL,
  	"name" varchar NOT NULL,
  	"first_trial_at" timestamp(3) with time zone,
  	"selection_due_at" timestamp(3) with time zone,
  	"due_ymd" varchar,
  	"decision_ymd" varchar,
  	"attendance_complete_at" timestamp(3) with time zone,
  	"manual_complete_at" timestamp(3) with time zone,
  	"manual_complete_by_id" integer,
  	"post_trial_status" "enum_trial_groups_post_trial_status" DEFAULT 'waiting',
  	"post_trial_send_at" timestamp(3) with time zone,
  	"post_trial_sent_at" timestamp(3) with time zone,
  	"outcomes_status" "enum_trial_groups_outcomes_status" DEFAULT 'waiting',
  	"outcomes_release_at" timestamp(3) with time zone,
  	"outcomes_released_at" timestamp(3) with time zone,
  	"outcomes_released_by_id" integer,
  	"selection_complete_at" timestamp(3) with time zone,
  	"meeting_at" timestamp(3) with time zone,
  	"meeting_notes" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "trial_groups_texts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "trial_groups_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"trial_sessions_id" integer,
  	"users_id" integer
  );
  
  CREATE TABLE "trial_followups" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"group_id" integer NOT NULL,
  	"entry_id" integer NOT NULL,
  	"player_name" varchar,
  	"kind" "enum_trial_followups_kind" NOT NULL,
  	"sent_at" timestamp(3) with time zone,
  	"resent_at" timestamp(3) with time zone,
  	"response" "enum_trial_followups_response",
  	"responded_at" timestamp(3) with time zone,
  	"reminder_at" timestamp(3) with time zone,
  	"reason" "enum_trial_followups_reason",
  	"reason_text" varchar,
  	"booked_session_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "trial_settings_reminders_off" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_trial_settings_reminders_off",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "trial_settings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"selection_days" numeric DEFAULT 7,
  	"email_hour" numeric DEFAULT 19,
  	"email_delay_hours" numeric DEFAULT 2,
  	"outcome_time" varchar DEFAULT '09:00',
  	"reminder_time" varchar DEFAULT '09:00',
  	"x_afternoon_time" varchar DEFAULT '15:00',
  	"coaches_see_contacts" boolean DEFAULT false,
  	"templates_attended_subject" varchar DEFAULT 'Thanks for coming to Rowville Eagles trials',
  	"templates_attended_body" varchar,
  	"templates_missed_subject" varchar DEFAULT 'We missed you at Rowville Eagles trials',
  	"templates_missed_body" varchar,
  	"templates_missed_reminder_subject" varchar DEFAULT 'Still keen to join the Rowville Eagles?',
  	"templates_missed_reminder_first_line" varchar DEFAULT 'Just checking in — we’d love to know if {{player_names}} is still keen to join the Rowville Eagles.',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  ALTER TABLE "selection_entries" ADD COLUMN "pending_invite_id" integer;
  ALTER TABLE "selection_entries" ADD COLUMN "another_notified_at" timestamp(3) with time zone;
  ALTER TABLE "trial_sessions" ADD COLUMN "attendance_done_at" timestamp(3) with time zone;
  ALTER TABLE "trial_sessions" ADD COLUMN "attendance_done_by_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "trial_groups_id" integer;
  ALTER TABLE "trial_groups" ADD CONSTRAINT "trial_groups_round_id_selection_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."selection_rounds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_groups" ADD CONSTRAINT "trial_groups_manual_complete_by_id_users_id_fk" FOREIGN KEY ("manual_complete_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_groups" ADD CONSTRAINT "trial_groups_outcomes_released_by_id_users_id_fk" FOREIGN KEY ("outcomes_released_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_groups_texts" ADD CONSTRAINT "trial_groups_texts_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."trial_groups"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trial_groups_rels" ADD CONSTRAINT "trial_groups_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."trial_groups"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trial_groups_rels" ADD CONSTRAINT "trial_groups_rels_trial_sessions_fk" FOREIGN KEY ("trial_sessions_id") REFERENCES "public"."trial_sessions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trial_groups_rels" ADD CONSTRAINT "trial_groups_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "trial_followups" ADD CONSTRAINT "trial_followups_group_id_trial_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."trial_groups"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_followups" ADD CONSTRAINT "trial_followups_entry_id_selection_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."selection_entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_followups" ADD CONSTRAINT "trial_followups_booked_session_id_trial_sessions_id_fk" FOREIGN KEY ("booked_session_id") REFERENCES "public"."trial_sessions"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_settings_reminders_off" ADD CONSTRAINT "trial_settings_reminders_off_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."trial_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "trial_groups_round_idx" ON "trial_groups" USING btree ("round_id");
  CREATE INDEX "trial_groups_manual_complete_by_idx" ON "trial_groups" USING btree ("manual_complete_by_id");
  CREATE INDEX "trial_groups_outcomes_outcomes_released_by_idx" ON "trial_groups" USING btree ("outcomes_released_by_id");
  CREATE INDEX "trial_groups_updated_at_idx" ON "trial_groups" USING btree ("updated_at");
  CREATE INDEX "trial_groups_created_at_idx" ON "trial_groups" USING btree ("created_at");
  CREATE INDEX "trial_groups_texts_order_parent" ON "trial_groups_texts" USING btree ("order","parent_id");
  CREATE INDEX "trial_groups_rels_order_idx" ON "trial_groups_rels" USING btree ("order");
  CREATE INDEX "trial_groups_rels_parent_idx" ON "trial_groups_rels" USING btree ("parent_id");
  CREATE INDEX "trial_groups_rels_path_idx" ON "trial_groups_rels" USING btree ("path");
  CREATE INDEX "trial_groups_rels_trial_sessions_id_idx" ON "trial_groups_rels" USING btree ("trial_sessions_id");
  CREATE INDEX "trial_groups_rels_users_id_idx" ON "trial_groups_rels" USING btree ("users_id");
  CREATE INDEX "trial_followups_group_idx" ON "trial_followups" USING btree ("group_id");
  CREATE INDEX "trial_followups_entry_idx" ON "trial_followups" USING btree ("entry_id");
  CREATE INDEX "trial_followups_booked_session_idx" ON "trial_followups" USING btree ("booked_session_id");
  CREATE INDEX "trial_followups_updated_at_idx" ON "trial_followups" USING btree ("updated_at");
  CREATE INDEX "trial_followups_created_at_idx" ON "trial_followups" USING btree ("created_at");
  CREATE INDEX "trial_settings_reminders_off_order_idx" ON "trial_settings_reminders_off" USING btree ("order");
  CREATE INDEX "trial_settings_reminders_off_parent_idx" ON "trial_settings_reminders_off" USING btree ("parent_id");
  ALTER TABLE "selection_entries" ADD CONSTRAINT "selection_entries_pending_invite_id_trial_sessions_id_fk" FOREIGN KEY ("pending_invite_id") REFERENCES "public"."trial_sessions"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "trial_sessions" ADD CONSTRAINT "trial_sessions_attendance_done_by_id_users_id_fk" FOREIGN KEY ("attendance_done_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_trial_groups_fk" FOREIGN KEY ("trial_groups_id") REFERENCES "public"."trial_groups"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "selection_entries_pending_invite_idx" ON "selection_entries" USING btree ("pending_invite_id");
  CREATE INDEX "trial_sessions_attendance_done_by_idx" ON "trial_sessions" USING btree ("attendance_done_by_id");
  CREATE INDEX "payload_locked_documents_rels_trial_groups_id_idx" ON "payload_locked_documents_rels" USING btree ("trial_groups_id");`)
  await db.execute(sql.raw(`ALTER TABLE "trial_settings" ALTER COLUMN "templates_attended_body" SET DEFAULT ${literal(ATTENDED)}`))
  await db.execute(sql.raw(`ALTER TABLE "trial_settings" ALTER COLUMN "templates_missed_body" SET DEFAULT ${literal(MISSED)}`))
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE IF EXISTS "trial_groups" CASCADE;
  DROP TABLE IF EXISTS "trial_groups_texts" CASCADE;
  DROP TABLE IF EXISTS "trial_groups_rels" CASCADE;
  DROP TABLE IF EXISTS "trial_followups" CASCADE;
  DROP TABLE IF EXISTS "trial_settings_reminders_off" CASCADE;
  DROP TABLE IF EXISTS "trial_settings" CASCADE;
  ALTER TABLE "selection_entries" DROP CONSTRAINT IF EXISTS "selection_entries_pending_invite_id_trial_sessions_id_fk";
  
  ALTER TABLE "trial_sessions" DROP CONSTRAINT IF EXISTS "trial_sessions_attendance_done_by_id_users_id_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_trial_groups_fk";
  
  DROP INDEX IF EXISTS "selection_entries_pending_invite_idx";
  DROP INDEX IF EXISTS "trial_sessions_attendance_done_by_idx";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_trial_groups_id_idx";
  ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "pending_invite_id";
  ALTER TABLE "selection_entries" DROP COLUMN IF EXISTS "another_notified_at";
  ALTER TABLE "trial_sessions" DROP COLUMN IF EXISTS "attendance_done_at";
  ALTER TABLE "trial_sessions" DROP COLUMN IF EXISTS "attendance_done_by_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "trial_groups_id";
  DROP TYPE IF EXISTS "public"."enum_trial_groups_post_trial_status";
  DROP TYPE IF EXISTS "public"."enum_trial_groups_outcomes_status";
  DROP TYPE IF EXISTS "public"."enum_trial_followups_kind";
  DROP TYPE IF EXISTS "public"."enum_trial_followups_response";
  DROP TYPE IF EXISTS "public"."enum_trial_followups_reason";
  DROP TYPE IF EXISTS "public"."enum_trial_settings_reminders_off";`)
}
