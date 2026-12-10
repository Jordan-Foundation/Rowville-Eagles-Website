import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/** Special price links (one player each) on tournament teams, and which link a place came from. Idempotent. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TABLE IF NOT EXISTS "tournament_squads_price_links" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"token" varchar NOT NULL,
  	"first_name" varchar NOT NULL,
  	"last_name" varchar NOT NULL,
  	"price" numeric NOT NULL,
  	"price_note" varchar,
  	"open" boolean DEFAULT true,
  	"email" varchar,
  	"mobile" varchar,
  	"sent_at" timestamp(3) with time zone
  );
  ALTER TABLE "tournament_invites" ADD COLUMN IF NOT EXISTS "join_link" varchar;
  DO $$ BEGIN
    ALTER TABLE "tournament_squads_price_links" ADD CONSTRAINT "tournament_squads_price_links_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."tournament_squads"("id") ON DELETE cascade ON UPDATE no action;
  EXCEPTION WHEN duplicate_object THEN null;
  END $$;
  CREATE INDEX IF NOT EXISTS "tournament_squads_price_links_order_idx" ON "tournament_squads_price_links" USING btree ("_order");
  CREATE INDEX IF NOT EXISTS "tournament_squads_price_links_parent_id_idx" ON "tournament_squads_price_links" USING btree ("_parent_id");
  CREATE INDEX IF NOT EXISTS "tournament_squads_price_links_token_idx" ON "tournament_squads_price_links" USING btree ("token");
  CREATE INDEX IF NOT EXISTS "tournament_invites_join_link_idx" ON "tournament_invites" USING btree ("join_link");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  DROP TABLE IF EXISTS "tournament_squads_price_links" CASCADE;
  DROP INDEX IF EXISTS "tournament_invites_join_link_idx";
  ALTER TABLE "tournament_invites" DROP COLUMN IF EXISTS "join_link";`)
}
