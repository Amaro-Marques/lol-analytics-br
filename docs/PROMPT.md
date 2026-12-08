# Prompt de Projeto: Plataforma de Analytics e Builds Meta para League of Legends

> Use este arquivo como contexto/prompt inicial para o agente de código (vibe coding).
> Cole-o inteiro no início da sessão e peça para executar uma fase por vez.

---

## 1. Objetivo

Construir um site de analytics, estudo e consulta de builds meta para League of Legends, inspirado em OP.GG, Lolalytics e Porofessor.gg, usando a API oficial da Riot Games como fonte de dados.

### Funcionalidades (escopo)

1. **Meta / Tier List:** win rate, pick rate e ban rate por campeão, role, elo e patch.
2. **Página de campeão:** build mais vencedora (itens iniciais, core, botas, situacionais), runas, ordem de skills, feitiços, matchups (melhores e piores counters).
3. **Busca de invocador:** perfil, rank, histórico de partidas, campeões mais jogados.
4. **Live Game (obrigatório):** ao buscar um invocador em partida, mostrar os 10 jogadores, campeões, runas, feitiços, rank, win rate no campeão e histórico recente (estilo Porofessor).
5. **Filtros globais:** patch, região, elo, role.

### Fora de escopo (por enquanto)

- Login/contas de usuário, pagamentos, overlay desktop, app mobile.

---

## 2. Stack (decidida, não alterar sem perguntar)

- **Linguagem:** TypeScript em todo o projeto (strict mode).
- **Frontend e API:** Next.js (App Router) + React, Tailwind CSS, shadcn/ui.
- **Banco:** PostgreSQL (Neon ou Supabase), com Drizzle ORM e migrations versionadas.
- **Cache e filas:** Redis + BullMQ.
- **Worker de ingestão:** processo Node separado (TypeScript), na mesma monorepo.
- **Validação:** Zod (respostas da Riot e inputs da API).
- **Testes:** Vitest (unitários), Playwright (smoke e2e das páginas principais).
- **Monorepo:** pnpm workspaces.
- **Deploy alvo:** site na Vercel; worker no Railway, Fly.io ou VPS; Postgres e Redis gerenciados.
- **Assets estáticos:** Data Dragon e/ou Community Dragon (ícones, nomes, itens, runas, feitiços).

---

## 3. Estrutura de pastas sugerida

```
/apps
  /web            # Next.js (UI + route handlers)
  /worker         # ingestão e agregação (BullMQ)
/packages
  /db             # schema Drizzle, migrations, queries compartilhadas
  /riot           # cliente da Riot API (rate limit, retry, tipos Zod)
  /shared         # tipos, constantes (regiões, elos, roles), utils
/docs
  PROMPT.md       # este arquivo
```

---

## 4. Integração com a Riot API

### Regras gerais

- Chave via variável de ambiente `RIOT_API_KEY`. **Nunca** commitar nem expor ao client-side.
- Toda chamada à Riot passa por um **único cliente** em `packages/riot`, que implementa:
  - **Rate limiting** respeitando os headers (`X-App-Rate-Limit`, `X-Method-Rate-Limit`, `Retry-After`) e limites por região e por método.
  - **Retry com backoff** em 429 e 5xx; sem retry em 4xx de cliente.
  - **Fila priorizada:** requisições de usuário (live game, busca) têm prioridade sobre ingestão em lote.
  - Tipagem e validação com Zod.
- A chave de desenvolvimento expira a cada 24h e tem limites baixos. Deixar o projeto pronto para trocar por production key sem mudar código.
- Confirmar limites, endpoints e políticas atuais em https://developer.riotgames.com antes de implementar (podem mudar).
- Respeitar as políticas da Riot (atribuição, "isn't endorsed by Riot Games", uso de dados). Incluir o aviso legal no rodapé.

### Endpoints principais (verificar versões vigentes)

- **ACCOUNT-V1:** Riot ID (gameName#tagLine) → PUUID (roteamento regional: americas, europe, asia).
- **SUMMONER-V4:** dados do invocador por PUUID (roteamento por plataforma: br1, na1, euw1, kr...).
- **LEAGUE-V4:** rank/elo (inclui listas Challenger, Grandmaster e Master para semear jogadores).
- **MATCH-V5:** lista de IDs por PUUID, detalhes e timeline da partida.
- **SPECTATOR-V5:** partida em andamento (Live Game).
- **CHAMPION-MASTERY-V4:** maestria por campeão (opcional, enriquece o Live Game).
- **Data Dragon / Community Dragon:** dados estáticos e imagens, versionados por patch.

---

## 5. Pipeline de dados

### 5.1 Ingestão (worker)

1. **Seed de jogadores:** a partir de LEAGUE-V4 (por elo mínimo e região configuráveis), obter PUUIDs.
2. **Coleta de match IDs** por PUUID (filtrar fila ranqueada solo/duo, com janela de tempo).
3. **Coleta de detalhes** de cada partida **apenas se ainda não existir** (idempotência por `match_id`).
4. **Persistência** apenas do necessário: patch, fila, duração, vencedor, e por participante: campeão, role/lane, itens, runas, feitiços, ordem de skills (se usar timeline), resultado, elo médio da partida.
5. **Descoberta:** novos PUUIDs encontrados nas partidas alimentam a fila (com limite de profundidade e deduplicação).
6. Tudo em **jobs BullMQ** com concorrência controlada, retries e métricas simples (jobs/min, 429s, backlog).

### 5.2 Agregação

- Job por patch (e incremental durante o patch atual) que calcula tabelas pré-agregadas. **Nunca calcular estatísticas em tempo real sobre partidas brutas nas requisições do site.**
- Dimensões: `patch × região × elo × role × campeão`.
- Métricas: jogos, vitórias, picks, bans, win rate, pick rate, ban rate; builds (itens/runas/feitiços/skills) com contagem e win rate; matchups (campeão A vs B por role).
- Aplicar **mínimo de amostra** (ex.: ocultar ou marcar builds com poucos jogos) e, se possível, intervalo de confiança simples (Wilson) para ordenar.

### 5.3 Recorte inicial (para caber nos rate limits)

- **Região inicial:** BR1 (plataforma `br1`, roteamento regional `americas`).
- **Elo inicial:** **Diamond+** (Diamond, Master, Grandmaster e Challenger). Semear jogadores via LEAGUE-V4 (ladder Diamond por divisão + listas Master, Grandmaster e Challenger).
- **Patch:** o atual, detectado automaticamente via Data Dragon (`versions.json`).
- **Multi-região desde o desenho:** a região **não pode ser hardcoded**. Deve existir um registro central em `packages/shared` (ex.: `REGIONS`), com, para cada região: ID da plataforma (`br1`, `kr`, `na1`, `euw1`...), cluster de roteamento regional (`americas`, `asia`, `europe`, `sea`), rótulo de exibição e flag `enabled`.
  - Região ativa na ingestão controlada por env, ex.: `INGEST_REGIONS=br1` (lista separada por vírgulas). Para adicionar a Coreia do Sul (KR) no futuro, basta cadastrar a região no registro e incluir `kr` na variável, **sem mudar schema nem lógica**.
  - Toda tabela, chave de cache, job e fila inclui `region`. Rate limits e filas BullMQ são **por região** (cada plataforma tem seus próprios limites).
  - Considerar que KR e outras regiões têm particularidades (volume maior, nomes de campeões/idioma, patch ligeiramente defasado entre regiões); manter agregados separados por região e, opcionalmente, um agregado "global".
- **Elo configurável:** `INGEST_MIN_TIER=DIAMOND` (valores válidos de IRON a CHALLENGER). A agregação usa `elo_bucket` (ex.: `diamond_plus`) para permitir outros recortes depois (Emerald+, Platinum+, All) sem refazer a coleta, desde que os dados brutos tenham o elo da partida.

---

## 6. Modelo de dados (rascunho, ajustar na implementação)

- `matches(match_id PK, region, queue_id, patch, game_version, duration, started_at, winner_team, avg_elo)`
- `match_participants(match_id FK, puuid, champion_id, team_id, role, spells, runes jsonb, items int[], skill_order text, win bool)` com índices por `(patch, champion_id, role)`.
- `players(puuid PK, region, riot_id, summoner_level, last_seen_at)`
- `player_ranks(puuid, queue, tier, division, lp, wins, losses, updated_at)`
- Tabelas agregadas: `agg_champion_role(patch, region, elo_bucket, role, champion_id, games, wins, bans)`, `agg_build_items`, `agg_build_runes`, `agg_build_skills`, `agg_matchups`.
- `ingestion_state` para controle de cursor/progresso e deduplicação.
- Todas as migrations via Drizzle; índices pensados para as queries das páginas de meta.

---

## 7. Live Game (requisito obrigatório)

### Fluxo

1. Usuário busca por Riot ID (`Nome#TAG`) + região.
2. Backend resolve PUUID (ACCOUNT-V1) e consulta **SPECTATOR-V5**.
3. Se **não estiver em partida:** mostrar estado vazio amigável, com link para o perfil e histórico.
4. Se **estiver em partida:** montar a tela com os 10 jogadores, separados por time.

### Dados por jogador (enriquecer em paralelo, com cache)

- Campeão, feitiços de invocador, runas (keystone e árvores).
- Rank solo/duo (LEAGUE-V4), win rate e LP.
- **Win rate e partidas no campeão atual** (a partir de MATCH-V5 recentes; usar cache e limitar a N partidas).
- Últimas partidas (resumo: W/L, campeão, KDA).
- Maestria no campeão (opcional).
- Indicadores simples: sequência de vitórias/derrotas, "main" do campeão, primeira partida no campeão.

### Requisitos técnicos

- Resposta **progressiva:** renderizar o esqueleto da partida imediatamente e preencher os dados por jogador conforme chegam (streaming/RSC com Suspense ou polling leve).
- **Cache em Redis:** Spectator com TTL curto (~15–30 s); rank e histórico com TTL maior (minutos). Deduplicar requisições concorrentes (request coalescing).
- Chamadas do Live Game usam a **fila de alta prioridade** do cliente Riot.
- Exibir ban de campeões, modo de jogo e tempo de partida.
- Tratar erros: 404 (sem partida), 429 (mostrar "tente novamente em Xs"), indisponibilidade da Riot.
- Futuro (não implementar agora): sugestões de build do campeão adversário usando as tabelas agregadas.

---

## 8. Páginas e rotas do site

- `/` — busca (Riot ID + região) e resumo do meta atual.
- `/tierlist` — tier list com filtros (patch, elo, role, região).
- `/champions/[slug]` — página do campeão (build, runas, skills, matchups). Parâmetro de role e patch.
- `/summoner/[region]/[riotId]` — perfil e histórico.
- `/live/[region]/[riotId]` — **Live Game**.
- `/api/*` — route handlers internos (busca, live, health). Sem expor a chave da Riot.
- SEO: metadados dinâmicos, sitemap, ISR/revalidate nas páginas de meta (por patch).

---

## 9. UI/UX

- Tema escuro por padrão, visual limpo e denso em dados, responsivo (mobile-first).
- Componentes reutilizáveis: tabela ordenável de campeões, cartão de build (ícones de itens/runas), badge de elo, barra de win rate, skeletons de carregamento.
- Ícones e nomes vindos do Data Dragon, versionados pelo patch atual.
- Acessibilidade básica (contraste, foco, alt text).
- Internacionalização: começar em **pt-BR**, estruturado para suportar en-US depois.

---

## 10. Qualidade e convenções

- TypeScript `strict`, ESLint + Prettier, imports absolutos por workspace.
- Variáveis de ambiente validadas com Zod no boot (`RIOT_API_KEY`, `DATABASE_URL`, `REDIS_URL`).
- Sem segredos no repositório; `.env.example` completo.
- Logs estruturados (pino) no worker; contadores de 429 e latência da Riot.
- Testes: unitários do rate limiter, do parser/validação da Riot e das fórmulas de agregação (win rate, Wilson); smoke e2e das páginas principais com dados mockados.
- Commits pequenos e descritivos; um PR/fase por vez.
- README com setup local (docker-compose para Postgres e Redis) e comandos principais.

---

## 11. Fases de entrega (executar uma por vez e parar para validação)

**Fase 0 — Fundação**
Monorepo pnpm, Next.js, worker, packages, docker-compose (Postgres + Redis), lint/format, env validation, CI básico.

**Fase 1 — Cliente Riot + Banco**
`packages/riot` com rate limit, retry, prioridade e tipos Zod; schema Drizzle e migrations; testes do cliente.

**Fase 2 — Ingestão**
Seed por LEAGUE-V4, coleta de match IDs e detalhes, persistência idempotente, descoberta de novos jogadores, métricas básicas.

**Fase 3 — Agregação**
Jobs de agregação por patch; tabelas agregadas; mínimo de amostra e Wilson; testes das fórmulas.

**Fase 4 — Site do meta**
Tier list e página de campeão (build, runas, skills, matchups), filtros, SEO e ISR.

**Fase 5 — Busca e perfil de invocador**
Resolução por Riot ID, rank, histórico de partidas, campeões mais jogados.

**Fase 6 — Live Game**
Spectator-V5, enriquecimento por jogador, cache Redis, renderização progressiva, estados de erro e vazio.

**Fase 7 — Polimento e produção**
Observabilidade, aviso legal, performance, production key da Riot, deploy.

---

## 12. Instruções para o agente

- Trabalhar **uma fase por vez**; ao fim de cada fase, resumir o que foi feito, como rodar e o que testar.
- Antes de implementar qualquer integração com a Riot, **consultar a documentação atual** (endpoints, versões, limites e políticas); não assumir de memória.
- Em caso de ambiguidade que mude arquitetura ou escopo, **perguntar** antes de decidir.
- Preferir soluções simples e legíveis; não adicionar dependências sem necessidade.
- Nunca expor `RIOT_API_KEY` ao client nem commitá-la.
- Manter o recorte inicial (BR1, Diamond+, patch atual) configurável por variáveis (`INGEST_REGIONS`, `INGEST_MIN_TIER`); adicionar KR ou outra região deve exigir apenas configuração e cadastro no registro de regiões.
- Registrar decisões importantes em `/docs/DECISIONS.md` (formato curto: contexto, decisão, consequência).
