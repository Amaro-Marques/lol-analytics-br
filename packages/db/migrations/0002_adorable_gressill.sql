CREATE TABLE "champion_role_stats" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "champion_role_stats_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"region" text NOT NULL,
	"patch" text NOT NULL,
	"role" text NOT NULL,
	"champion_id" integer NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"win_rate" numeric(5, 4) NOT NULL,
	"pick_rate" numeric(5, 4) NOT NULL,
	"wilson_lower" numeric(5, 4),
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "champion_role_stats_key_uidx" ON "champion_role_stats" USING btree ("region","patch","role","champion_id");