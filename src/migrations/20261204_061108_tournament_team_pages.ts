import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "tournament_squads_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  ALTER TABLE "tournament_squads" ADD COLUMN "team_id" integer;
  ALTER TABLE "tournament_squads_rels" ADD CONSTRAINT "tournament_squads_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."tournament_squads"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "tournament_squads_rels" ADD CONSTRAINT "tournament_squads_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "tournament_squads_rels_order_idx" ON "tournament_squads_rels" USING btree ("order");
  CREATE INDEX "tournament_squads_rels_parent_idx" ON "tournament_squads_rels" USING btree ("parent_id");
  CREATE INDEX "tournament_squads_rels_path_idx" ON "tournament_squads_rels" USING btree ("path");
  CREATE INDEX "tournament_squads_rels_users_id_idx" ON "tournament_squads_rels" USING btree ("users_id");
  ALTER TABLE "tournament_squads" ADD CONSTRAINT "tournament_squads_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "tournament_squads_team_idx" ON "tournament_squads" USING btree ("team_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "tournament_squads" DROP CONSTRAINT IF EXISTS "tournament_squads_team_id_teams_id_fk";
  DROP INDEX IF EXISTS "tournament_squads_team_idx";
  ALTER TABLE "tournament_squads" DROP COLUMN IF EXISTS "team_id";
  DROP TABLE IF EXISTS "tournament_squads_rels" CASCADE;`)
}
