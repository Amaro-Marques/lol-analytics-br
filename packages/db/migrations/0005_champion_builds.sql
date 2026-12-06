-- As opções passam a pertencer a uma build (runa principal e dois itens). As linhas antigas não
-- têm build e usam tipos que saem (keystone, core): são dados derivados, que a próxima agregação
-- recalcula, então são apagadas antes da troca de coluna, índice e check.
DELETE FROM "champion_build_options";--> statement-breakpoint
ALTER TABLE "champion_build_options" DROP CONSTRAINT "champion_build_options_kind_check";--> statement-breakpoint
DROP INDEX "champion_build_options_key_uidx";--> statement-breakpoint
ALTER TABLE "champion_build_options" ADD COLUMN "build" integer[] NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "champion_build_options_key_uidx" ON "champion_build_options" USING btree ("region","patch","champion_id","role","build","kind","ids");--> statement-breakpoint
ALTER TABLE "champion_build_options" ADD CONSTRAINT "champion_build_options_kind_check" CHECK ("champion_build_options"."kind" in ('build', 'rune_page', 'spells', 'boots', 'item'));
