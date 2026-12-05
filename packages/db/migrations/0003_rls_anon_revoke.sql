-- O Supabase expõe as tabelas de `public` pela API automática (PostgREST) e, por padrão, concede
-- tudo a `anon` e `authenticated`. Aqui fechamos isso: RLS ligado sem policies (anon e
-- authenticated não veem nem alteram nada) e privilégios revogados.
-- O worker conecta como dono das tabelas, que não passa pelo RLS, então não é afetado.
-- Os papéis só existem no Supabase: em outros bancos (ex.: PGlite nos testes) o bloco é pulado.
-- Cada instrução fica separada pelo marcador de breakpoint do drizzle (como na 0002), porque o
-- migrator do PGlite executa uma instrução por vez.

alter table "champion_role_stats" enable row level security;
--> statement-breakpoint
alter table "ingestion_state" enable row level security;
--> statement-breakpoint
alter table "match_participants" enable row level security;
--> statement-breakpoint
alter table "matches" enable row level security;
--> statement-breakpoint
alter table "player_ranks" enable row level security;
--> statement-breakpoint
alter table "players" enable row level security;
--> statement-breakpoint
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon')
    and exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all tables in schema public from anon, authenticated;
    revoke all on all sequences in schema public from anon, authenticated;

    -- Tabelas criadas no futuro pelo mesmo papel não recebem os privilégios padrão do Supabase.
    alter default privileges in schema public revoke all on tables from anon, authenticated;
    alter default privileges in schema public revoke all on sequences from anon, authenticated;
  end if;
end $$;
