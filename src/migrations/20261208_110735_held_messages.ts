import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  DO $$ BEGIN
    CREATE TYPE "public"."enum_held_messages_channel" AS ENUM('email', 'sms', 'push');
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE TABLE IF NOT EXISTS "held_messages" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"channel" "enum_held_messages_channel" NOT NULL,
  	"summary" varchar NOT NULL,
  	"send_after" timestamp(3) with time zone NOT NULL,
  	"source" varchar,
  	"data" jsonb NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "held_messages_id" integer;
  CREATE INDEX IF NOT EXISTS "held_messages_send_after_idx" ON "held_messages" USING btree ("send_after");
  CREATE INDEX IF NOT EXISTS "held_messages_updated_at_idx" ON "held_messages" USING btree ("updated_at");
  CREATE INDEX IF NOT EXISTS "held_messages_created_at_idx" ON "held_messages" USING btree ("created_at");
  DO $$ BEGIN
    ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_held_messages_fk" FOREIGN KEY ("held_messages_id") REFERENCES "public"."held_messages"("id") ON DELETE cascade ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_held_messages_id_idx" ON "payload_locked_documents_rels" USING btree ("held_messages_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_held_messages_fk";
  DROP INDEX IF EXISTS "payload_locked_documents_rels_held_messages_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN IF EXISTS "held_messages_id";
  DROP TABLE IF EXISTS "held_messages" CASCADE;
  DROP TYPE IF EXISTS "public"."enum_held_messages_channel";`)
}
