CREATE TABLE "ingestion_state" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ingestion_state_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"region" text NOT NULL,
	"kind" text NOT NULL,
	"scope" text NOT NULL,
	"cursor" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_participants" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "match_participants_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"match_id" text NOT NULL,
	"region" text NOT NULL,
	"patch" text NOT NULL,
	"puuid" text NOT NULL,
	"team_id" integer NOT NULL,
	"champion_id" integer NOT NULL,
	"role" text,
	"spells" integer[] NOT NULL,
	"runes" jsonb NOT NULL,
	"items" integer[] NOT NULL,
	"skill_order" text,
	"win" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"match_id" text PRIMARY KEY NOT NULL,
	"region" text NOT NULL,
	"queue_id" integer NOT NULL,
	"patch" text NOT NULL,
	"game_version" text NOT NULL,
	"duration_seconds" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"winner_team_id" integer NOT NULL,
	"avg_elo_score" numeric(10, 2),
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_ranks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "player_ranks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"puuid" text NOT NULL,
	"region" text NOT NULL,
	"queue" text NOT NULL,
	"tier" text NOT NULL,
	"division" text,
	"lp" integer NOT NULL,
	"wins" integer NOT NULL,
	"losses" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"puuid" text PRIMARY KEY NOT NULL,
	"region" text NOT NULL,
	"riot_id" text,
	"summoner_level" integer,
	"last_seen_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "match_participants" ADD CONSTRAINT "match_participants_match_id_matches_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("match_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_ranks" ADD CONSTRAINT "player_ranks_puuid_players_puuid_fk" FOREIGN KEY ("puuid") REFERENCES "public"."players"("puuid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ingestion_state_region_kind_scope_uidx" ON "ingestion_state" USING btree ("region","kind","scope");--> statement-breakpoint
CREATE UNIQUE INDEX "match_participants_match_puuid_uidx" ON "match_participants" USING btree ("match_id","puuid");--> statement-breakpoint
CREATE INDEX "match_participants_puuid_idx" ON "match_participants" USING btree ("puuid");--> statement-breakpoint
CREATE INDEX "match_participants_meta_idx" ON "match_participants" USING btree ("region","patch","champion_id","role");--> statement-breakpoint
CREATE INDEX "matches_region_patch_queue_idx" ON "matches" USING btree ("region","patch","queue_id");--> statement-breakpoint
CREATE UNIQUE INDEX "player_ranks_puuid_queue_uidx" ON "player_ranks" USING btree ("puuid","queue");--> statement-breakpoint
CREATE INDEX "player_ranks_ladder_idx" ON "player_ranks" USING btree ("region","queue","tier","division");