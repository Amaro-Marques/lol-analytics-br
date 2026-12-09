-- Marcos de match_ids gravados só com o puuid, antes do escopo puuid|profundidade
-- (DECISIONS 030). Não são mais lidos. Escopos com '|' e outros kinds ficam.
delete from "ingestion_state" where "kind" = 'match_ids' and "scope" not like '%|%';
