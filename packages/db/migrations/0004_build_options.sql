CREATE TABLE "champion_build_options" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "champion_build_options_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"region" text NOT NULL,
	"patch" text NOT NULL,
	"role" text NOT NULL,
	"champion_id" integer NOT NULL,
	"kind" text NOT NULL,
	"ids" integer[] NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "champion_build_options_kind_check" CHECK ("champion_build_options"."kind" in ('rune_page', 'keystone', 'spells', 'core', 'boots', 'item'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "champion_build_options_key_uidx" ON "champion_build_options" USING btree ("region","patch","champion_id","role","kind","ids");
--> statement-breakpoint
-- Como as outras tabelas (0003): RLS ligado sem policies, então anon e authenticated do Supabase
-- não leem nada. Os privilégios padrão já foram revogados na 0003 para tabelas novas.
alter table "champion_build_options" enable row level security;
