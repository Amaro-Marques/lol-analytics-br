# Decisões técnicas

Formato curto: contexto, decisão, consequência. Novas decisões entram no fim, com número sequencial.

## 001 — Monorepo com pnpm workspaces

- **Contexto:** o roteiro pede web, worker e pacotes compartilhados no mesmo repositório (PROMPT §3).
- **Decisão:** pnpm 12.26.0, fixado em `packageManager`. Os pacotes internos (`@lol/*`) são publicados como fonte TypeScript, sem etapa de build. `packages/shared` expõe subpaths em `exports` (ex.: `@lol/shared/regions`) em vez de um barrel.
- **Consequência:** o Next compila `@lol/shared` por `transpilePackages`, e o worker roda com `tsx`. Importar `@lol/shared/regions` no client não puxa o Zod.

## 002 — TypeScript 6.0.3, não 7.x

- **Contexto:** `typescript-eslint` 8.74 e `eslint-config-next` 16.5 declaram peer `typescript >=4.8.4 <6.1.0`. A série 7.x fica fora desse intervalo.
- **Decisão:** `typescript` fixado em `6.0.3`.
- **Consequência:** reavaliar quando os plugins de lint suportarem TypeScript 7.

## 003 — ESLint 9, não 10

- **Contexto:** `eslint-config-next` 16.5 traz `eslint-plugin-import`, `jsx-a11y` e `react`, que declaram peer `eslint <= 9`. Com ESLint 10 o `pnpm install` acusa peer não atendido.
- **Decisão:** `eslint` e `@eslint/js` em `^9.39.5`.
- **Consequência:** migrar para ESLint 10 quando o ecossistema do Next suportar. O pnpm exibe aviso de deprecação para `eslint@9.39.5`, que deve ser acompanhado.

## 004 — Registro central de regiões

- **Contexto:** o roteiro exige multi-região sem código fixo (PROMPT §5.3). A página oficial da API (`developer.riotgames.com/docs/lol`), lida em 2026-12-05, lista 16 plataformas: `br1`, `la1`, `la2`, `na1`, `kr`, `jp1`, `euw1`, `eun1`, `tr1`, `ru`, `oc1`, `ph2`, `sg2`, `th2`, `tw2`, `vn2`. A página não lista `me1`.
- **Decisão:** [packages/shared/src/regions.ts](../packages/shared/src/regions.ts) registra essas 16 plataformas, com cluster de roteamento e `enabled`. `INGEST_REGIONS` aceita apenas ids habilitados.
- **Consequência:** adicionar uma região é cadastrar a entrada e incluí-la em `INGEST_REGIONS`, sem mudar schema nem lógica.
- **Pendência, parcialmente resolvida na Fase 1:** o Reference de ACCOUNT-V1 lista AMERICAS, ASIA e EUROPE como roteamento regional. O de MATCH-V5 lista também SEA. Os seletores de plataforma de SUMMONER-V4 e LEAGUE-V4 incluem `me1` e não incluem `ph2`, o que diverge da lista desta decisão. Continuam em aberto o cluster de `me1` e de `ph2`, e se ACCOUNT-V1 aceita o cluster `sea` para OC1, SG2, TH2, TW2 e VN2. A ingestão da Fase 1 usa só `br1` (americas), então isso não bloqueia nada agora. Confirmar antes de ativar uma região do cluster `sea`.

## 005 — Validação de env com Zod no boot

- **Contexto:** PROMPT §10 exige validação no boot de `RIOT_API_KEY`, `DATABASE_URL` e `REDIS_URL`.
- **Decisão:** `parseServerEnv` em `@lol/shared/env`. O web valida em `src/instrumentation.ts`, então falha ao iniciar. O worker valida no bootstrap. Padrões: `INGEST_REGIONS=br1`, `INGEST_MIN_TIER=DIAMOND`.
- **Consequência:** nenhum componente client importa `@lol/shared/env`. Para reforçar isso, o pacote `server-only` pode entrar mais tarde.

## 006 — Carregar o `.env` da raiz sem dependência extra

- **Contexto:** o Next só lê `.env` dentro da pasta do app. O worker não lê nada sozinho.
- **Decisão:** os scripts usam `node --env-file-if-exists=../../.env`. O Node 22.9+ tem a flag nativa.
- **Consequência:** `engines.node` fica em `>=22.9.0`. Sem `.env` o processo segue, usando só o ambiente do shell.

## 007 — Postgres 17 e Redis 7 em Docker Compose

- **Contexto:** PROMPT §2 pede Postgres (Neon ou Supabase em produção) e Redis.
- **Decisão:** [docker-compose.yml](../docker-compose.yml) sobe `postgres:17-alpine` e `redis:7-alpine`, com portas presas em `127.0.0.1`. As credenciais são só de dev local.
- **Pendência:** o Docker não estava disponível no ambiente em que a Fase 0 foi montada, então o compose não foi executado. Validar com `docker compose up -d`.

## 008 — shadcn/ui entra com o primeiro componente

- **Contexto:** PROMPT §2 define shadcn/ui, mas nenhum componente é usado na Fase 0.
- **Decisão:** sem `components.json` e sem `clsx`/`tailwind-merge` por enquanto. A inicialização acontece com o primeiro componente, via `shadcn init`.
- **Consequência:** evita dependências sem uso. A home usa apenas HTML e Tailwind.

## 009 — Tokens de cor em `@theme` (Tailwind v4)

- **Contexto:** o brief fixa tema escuro com acento dourado (`#c8aa6e`) e sem fonte externa.
- **Decisão:** tokens `ink`, `panel`, `line`, `parchment`, `mist`, `gold` e `gold-soft` em [apps/web/src/app/globals.css](../apps/web/src/app/globals.css). Títulos usam uma pilha serif do sistema, e o corpo, uma pilha sans do sistema.
- **Consequência:** contraste medido: texto secundário 6.05–6.66:1 e botão 8.74:1, acima de AA.

## 010 — Build scripts liberados por allowlist

- **Contexto:** o pnpm 12 bloqueia scripts de instalação de dependências por padrão.
- **Decisão:** apenas `esbuild` está em `allowBuilds` ([pnpm-workspace.yaml](../pnpm-workspace.yaml)). Outras dependências que precisarem de script devem ser aprovadas uma a uma.
- **Fase 2:** `msgpackr-extract`, dependência do BullMQ, foi aprovado com `pnpm approve-builds msgpackr-extract`, sem liberar nada em lote.

## 011 — Vitest 5 com um config na raiz

- **Decisão:** [vitest.config.ts](../vitest.config.ts) cobre `packages/*/src` e `apps/*/src`. Os testes da Fase 0 cobrem o registro de regiões e a validação de env.
- **Consequência:** os testes unitários do rate limiter e do parser da Riot (Fase 1) entram no mesmo config.

## 012 — Repositório em SHA-256 exige `GIT_DEFAULT_HASH` no CI

- **Contexto:** o repositório usa `extensions.objectformat=sha256`. O `git init` do runner cria SHA-1 por padrão, e o `actions/checkout@v4` falhava com `couldn't find remote ref`, mesmo com a ref de merge existindo.
- **Decisão:** o job do CI define `GIT_DEFAULT_HASH: sha256` ([ci.yml](../.github/workflows/ci.yml)). Assim o checkout cria um repositório compatível sem trocar de action.
- **Consequência:** ferramentas locais que criem repositórios novos com outro formato não se comunicam com este remoto. Ao clonar, confirme `git rev-parse --show-object-format` com resultado `sha256`.

## 013 — Cliente Riot com limites por região e método

- **Contexto:** o roteiro exige rate limit por região e por método, retry com backoff em 429 e 5xx (sem repetir 4xx) e prioridade para chamadas de usuário. A página de portal, lida em 2026-12-05, descreve três tipos de limite (application, method e service), todos por região, e confirma `Retry-After` e `X-Rate-Limit-Type` no 429. Ela não nomeia `X-App-Rate-Limit`, `X-Method-Rate-Limit` nem o header da chave (`X-Riot-Token`).
- **Decisão:** [packages/riot](../packages/riot) é o único ponto de chamada à Riot. Cada região (plataforma) tem um bucket de app e um bucket por endpoint. As janelas vêm de `X-App-Rate-Limit` e `X-Method-Rate-Limit` (formato `limite:segundos`), com os limites da chave de desenvolvimento (20/1s e 100/120s) até a primeira resposta. Um 429 bloqueia pelo `Retry-After` o bucket indicado em `X-Rate-Limit-Type` (os dois, se o header faltar). 5xx e falha de rede repetem com backoff exponencial e jitter, com espera de até 8 s. Outros 4xx não são repetidos. A fila de espera atende `user` antes de `ingest`, por ordem de chegada dentro de cada prioridade.
- **Consequência:** o bucket de app é por plataforma, mesmo quando a chamada usa o host regional. A documentação lida não diz se o limite é compartilhado entre plataformas do mesmo cluster, então isso precisa ser confirmado. Em 2026-12-05, uma chamada ao ACCOUNT-V1 com chave de desenvolvimento confirmou o `X-Riot-Token` (a chave foi aceita) e devolveu `X-App-Rate-Limit: 100:120,20:1`, `X-App-Rate-Limit-Count` e `X-Method-Rate-Limit: 1000:60`. O limite de app observado coincide com os padrões deste cliente. Na mesma data, as respostas de ACCOUNT-V1, SUMMONER-V4, LEAGUE-V4 (by-puuid) e MATCH-V5 (ids e detalhe) foram validadas contra os schemas com dados reais de um jogador BR. A ladder (`entries/{queue}/{tier}/{division}`) e os endpoints de Master+ ainda não foram testados. Na ladder, `puuid` é opcional no schema, e a Fase 2 depende dele: precisa confirmar que a resposta o traz.
- **Timeout (2026-12-05):** cada tentativa tem `timeoutMs` (10 s por padrão), que cancela a requisição, inclusive a leitura do corpo. O estouro vira `RiotNetworkError` e entra no retry. Sem timeout, uma requisição presa ocupava um dos 8 slots do worker sem limite. Na validação, o worker ficou parado com 8 jobs ativos e nenhuma chamada à Riot por vários minutos, e a causa não foi confirmada.

## 014 — Schema Postgres e testes com PGlite

- **Contexto:** o roteiro define o modelo (PROMPT §6). A skill de Postgres do Supabase pede chaves `bigint` identity, tipos explícitos, índices em chaves estrangeiras e inserção idempotente. O Docker não está disponível na máquina de desenvolvimento, então os testes não usam o Postgres do compose.
- **Decisão:** `matches` e `players` usam o id da Riot como chave (`match_id` e `puuid`), o que deixa a ingestão idempotente pela própria chave. As demais tabelas usam identity `bigint`. Todas têm `region`, porque limites e filas são por região. `match_participants` repete `patch` para cumprir o índice `(patch, champion_id, role)` previsto no roteiro, com `region` à frente. A migration é gerada pelo drizzle-kit em [packages/db/migrations](../packages/db/migrations). Os testes aplicam essa migration num PGlite em memória, então o SQL testado é o que vai para o banco.
- **Consequência:** a FK de `match_participants.match_id` fica coberta pelo índice único `(match_id, puuid)`, e a de `player_ranks.puuid` pelo índice `(puuid, queue)`. `match_participants.puuid` não tem FK para `players`, porque um participante pode aparecer antes do jogador ser cadastrado. Alterar o schema exige `pnpm --filter @lol/db db:generate` e revisar o SQL gerado. A pasta de migrations fica fora do Prettier. O driver de conexão ainda não está instalado: entra na Fase 2, junto com a ingestão.
- **Pendência:** aplicar as migrations no Postgres real com `docker compose up -d` e confirmar que sobem sem erro.

## 015 — Pipeline de ingestão em três passos

- **Contexto:** o roteiro (PROMPT §5.1) pede semente pela LEAGUE-V4, ids de partida por jogador filtrados por fila e janela de tempo, detalhe só para partidas ainda não gravadas, descoberta de novos PUUIDs com limite de profundidade e idempotência.
- **Decisão:** três tipos de job. `seed` lê a ladder por divisão e as listas apex, a partir de `INGEST_MIN_TIER`. `match-ids` busca os ids da fila 420 nos últimos 14 dias, até 20 por jogador, e enfileira só os que ainda não estão em `matches`. `match` busca o detalhe e grava a partida com os participantes numa transação. A profundidade segue estas regras: sementes têm profundidade 0; participantes de uma partida ficam com a profundidade do jogador de origem + 1; `players.discovered_depth` guarda a menor profundidade já vista. Partidas de profundidade até `maxDepth` (padrão 1) expandem os participantes. A frescura é controlada por `ingestion_state`: a busca de ids de um jogador não se repete antes de 6 h. Partida inexistente (404) vira `not-found`, sem erro. Partida fora da fila 420 ou sem vencedor é recusada, com o motivo registrado no resultado do handler. Os parâmetros ficam em [apps/worker/src/config.ts](../apps/worker/src/config.ts).
- **Consequência:** `avg_elo_score` fica nulo nesta fase, porque exigiria o elo de cada participante, que não é buscado. Em 2026-12-05, a ladder foi validada com a chave de desenvolvimento: as entradas trazem `puuid`. A lista apex (`masterleagues`) não traz `leagueId` no topo, e o schema foi ajustado para aceitar isso. Entradas sem `puuid` são contadas e ignoradas. Aumentar `maxDepth` multiplica o volume de chamadas à Riot, então exige nova medição.

## 016 — Filas BullMQ: jobId sem `:` e falhas definitivas sem repetição

- **Contexto:** o BullMQ 6.7.12 recusa jobId com `:` (`Custom Id cannot contain :`), exceto no formato legado de repetição, com exatamente três partes. O próprio código do BullMQ marca essa exceção para remoção em versão futura.
- **Decisão:** as chaves de deduplicação usam `|` como separador (`match-ids|br1|<puuid>` e `match|br1|<matchId>`). Cada job tem 3 tentativas com backoff exponencial de 5 s. Erro definitivo vira `UnrecoverableError`: 4xx da Riot, exceto 429, e resposta fora do schema. 5xx, 429 e falha de rede voltam para a fila. Jobs concluídos são removidos; os que falharam ficam 24 h. A semente tem um agendador por região (`seed-<região>`), a cada 6 h, e uma semente imediata no boot. A concorrência é 8 por processo. Roda um único processo de worker, porque o rate limit do cliente Riot está em memória.
- **Consequência:** um job que falhou permanece na fila de falhas por 24 h e impede o reenfileiramento do mesmo jobId nesse período. Uma chave expirada (401) falha todos os jobs sem repetição, então o log de falhas precisa ser observado. Escalar para mais de um processo exige rate limit compartilhado, o que fica para depois. Redis não está disponível na máquina de desenvolvimento: a fila não foi executada de ponta a ponta. Foram testados o separador de jobId, a classificação de erro e a janela de métricas.

## 017 — postgres-js com `prepare: false`

- **Contexto:** o Supabase expõe o Postgres por pooler de transação, que não mantém prepared statements entre conexões.
- **Decisão:** [packages/db/src/client.ts](../packages/db/src/client.ts) usa `postgres` (postgres-js 4.2.0) com `prepare: false` e pool de 5 conexões. Os testes continuam com PGlite.
- **Consequência:** o driver de runtime não foi validado contra um Postgres real, porque o Docker não está disponível. A primeira execução com um `DATABASE_URL` real é o teste de fumaça. Ainda falta confirmar o comportamento com o pooler de transação do Supabase.

## 018 — Agregação por patch: taxa de vitória, taxa de escolha e Wilson

- **Contexto:** o roteiro (PROMPT §11, Fase 3) pede jobs de agregação por patch, tabelas agregadas, mínimo de amostra, intervalo de Wilson e testes das fórmulas. A taxa bruta de vitória não serve para ordenar campeões com poucas partidas.
- **Decisão:** a tabela `champion_role_stats` tem uma linha por (região, patch, posição, campeão), com jogos, vitórias, taxa de vitória, taxa de escolha e o limite inferior de Wilson a 95% (z = 1,96). A taxa de escolha é o número de jogos do campeão na posição dividido pelos jogos da mesma posição no patch e na região. Partidas sem posição ficam de fora. O limite de Wilson só é calculado com pelo menos 100 jogos (`minSampleGames` em [config.ts](../apps/worker/src/config.ts)); abaixo disso a coluna fica nula. As fórmulas ficam em [packages/shared/src/stats.ts](../packages/shared/src/stats.ts), para o site reusar a mesma regra. Cada (região, patch) é recalculado inteiro numa transação, então reexecutar não duplica linhas. O job `aggregate` roda por região a cada hora e uma vez no boot, na mesma fila `ingest`.
- **Consequência:** esta fase cobre campeão por posição. Builds (itens e runas), matchups e ordem de habilidades ficam para a Fase 4, quando o site precisar deles: `match_participants` já guarda os dados. Recalcular o patch inteiro a cada hora custa o número de partidas do patch. Com o volume atual isso é barato; se o volume crescer, a agregação incremental é o próximo passo. As fórmulas são testadas contra valores de referência, ainda não contra dados reais da Riot.

## 019 — RLS ligado e privilégios de `anon` e `authenticated` revogados

- **Contexto:** o Supabase expõe as tabelas de `public` pela API automática (PostgREST). Por padrão, concede a `anon` e `authenticated` acesso às tabelas criadas nesse schema. A chave `anon` fica no navegador, então qualquer visitante conseguiria ler e alterar as tabelas do modelo pela API.
- **Decisão:** a [migration 0003](../packages/db/migrations/0003_rls_anon_revoke.sql) liga RLS nas seis tabelas, sem policies, e revoga de `anon` e `authenticated` os privilégios em tabelas e sequências de `public`, incluindo os privilégios padrão de tabelas futuras. O bloco de revogação só roda quando os dois papéis existem, o que deixa a migration aplicável no PGlite dos testes.
- **Consequência:** o worker e os testes conectam como dono das tabelas, que ignora RLS, então não são afetados. Leituras feitas pelo navegador com a chave `anon` passam a falhar; as consultas do site devem ficar no servidor, com a conexão de `DATABASE_URL`. O migrator não reexecuta uma migration já registrada em `__drizzle_migrations`. Por isso a versão ajustada do arquivo, com o bloco condicional, não muda o que está no Supabase. Verificado no Supabase: RLS ativo nas seis tabelas, nenhum privilégio para `anon` ou `authenticated`, e `SET ROLE anon` retorna `permission denied` (42501).

## 020 — Site do meta: nomes pelo Data Dragon e tier list sem tiers fixos

- **Contexto:** a Fase 4 mostra campeões por posição. O banco guarda só o `champion_id`, sem nomes nem ícones. Os nomes e ícones vêm do Data Dragon, o CDN público da Riot, que a documentação permite usar em terceiros. O aviso de que o site não é endossado pela Riot já está no rodapé. Só combinações com pelo menos 100 jogos (`minSampleGames`) recebem limite de Wilson; as demais aparecem abaixo do mínimo.
- **Decisão:** nomes, títulos e ícones vêm de `champion.json` em `pt_BR`, pela versão do patch em `versions.json`, cacheados pelo Next por um dia. A tier list ordena pelo limite de Wilson e, depois, mostra as combinações abaixo do mínimo de amostra por jogos, sem Wilson. Não há faixas S/A/B: o corte de faixas é uma decisão de produto que fica para depois. Os dados são lidos no servidor com `DATABASE_URL`. As páginas são renderizadas por requisição, e as consultas ficam em cache de uma hora (`unstable_cache`). Assim o build não consulta o banco, que não existe no CI. Build, runas, skills e matchups ficam fora desta fase.
- **Consequência:** se o Data Dragon sair do ar, a página mostra o id do campeão no lugar do nome. Os ids numéricos continuam válidos porque o `key` do `champion.json` é o id da API da Riot, validado no JSON real. A skill order não é coletada, então não há como exibi-la sem mudar a ingestão.

## 021 — Busca e perfil de invocador ao vivo, sem gravar no banco

- **Contexto:** a Fase 5 busca qualquer Riot ID, inclusive jogadores fora da ingestão. Gravar esses jogadores e partidas no banco misturaria amostras arbitrárias na agregação do meta, que é por patch e região.
- **Decisão:** o perfil consulta a Riot na hora: conta por Riot ID, nível, liga solo/duo e as últimas 20 partidas ranqueadas solo/duo. O resultado fica em cache de dez minutos por região e Riot ID (`unstable_cache`), e erros não entram no cache. As chamadas usam prioridade `user`, à frente da ingestão. Nada é gravado no banco.
- **Consequência:** uma busca nova custa cerca de 24 chamadas à Riot (conta, nível, liga, ids e uma por partida). Com a chave de desenvolvimento (100 requisições a cada 2 minutos), buscas seguidas podem esperar o limite liberar. Web e worker têm cada um o seu limitador e dividem a cota da chave sem coordenação. Com a chave de produção, isso deixa de pesar. Partidas que a Riot não devolve são contadas e avisadas na página, sem derrubar o perfil. Histórico e campeões mais jogados usam só as 20 partidas mais recentes, não a temporada inteira. K/D/A entrou no schema do participante como opcional, para a ingestão não quebrar se a Riot omitir o campo.

## 022 — Partida ao vivo dentro da política da Riot

- **Contexto:** a Fase 6 mostra a partida em andamento de um Riot ID (SPECTATOR-V5), com campeão, Riot ID e elo de cada participante. A política de desenvolvedor proíbe produto que mostre informação da sessão de jogo que o jogador ainda não conhece, e informação que dê vantagem competitiva e não esteja no cliente. Ela também exige Riot ID no lugar do nome de invocador, e proíbe produto público com chave de desenvolvimento, que expira em 24 h.
- **Decisão:** a página mostra só o que o cliente da partida já exibe: campeão, time, Riot ID e elo ranqueado solo/duo. Não há taxa de vitória nem histórico dos adversários. Bot e jogador sem PUUID (oculto pela partida) não são identificados. Nada é gravado no banco. Cache Redis: partida e ausência de partida por 30 s, jogador por 5 min, Riot ID por 1 h. A página fica atrás de `LIVE_GAME_ENABLED`, desligada por padrão.
- **Consequência:** publicar exige chave de produção aprovada pela Riot e `LIVE_GAME_ENABLED=true` só no ambiente aprovado. A política não diz se o elo dos adversários já é informação conhecida pelo jogador. Exibir elo é uma interpretação, a confirmar no pedido de chave de produção. A política também não fixa tempo de cache; 30 s e 5 min são escolhas conservadoras. A exigência de opt-in para histórico vale só para a fila customizada. Por isso a Fase 5 (ranqueada solo/duo) não é afetada.

## 023 — Estatísticas recentes por jogador na partida ao vivo, atrás de flag

- **Contexto:** o pedido da Fase 6 incluiu taxa de vitória, K/M/A, campeão e posição de cada jogador, como op.gg e porofessor.gg mostram. Esses dados vêm do histórico (MATCH-V5), não do cliente da partida. A decisão 022 exclui esse tipo de informação, e o responsável pelo projeto decidiu implementar mesmo assim, depois de o risco de política ter sido apresentado.
- **Decisão:** com `LIVE_GAME_STATS_ENABLED=true`, cada participante mostra o elo com PDL e a taxa de vitória da fila da partida, além das últimas partidas ranqueadas dessa fila (até 5): vitórias e derrotas, K/M/A médio, posição mais jogada e campeão mais jogado. A flag fica desligada no código e no `.env.example`. Ligada só no `.env` local. Cache Redis de 10 min por jogador e fila. Partida que falha fica de fora; se todas falharem, o erro não entra no cache.
- **Consequência:** uma consulta com 10 jogadores custa cerca de 82 chamadas à Riot: 2 por jogador para Riot ID e elo, 6 por jogador para as estatísticas (ids e cinco partidas), mais 2 para a partida e a conta. A chave de desenvolvimento aceita 100 chamadas a cada 2 min, dividida com o perfil. Em produção a flag tem de ficar desligada até a Riot aprovar esse uso ou as estatísticas serem removidas. Antes de qualquer uso público, confirmar com o Developer Support da Riot. A decisão 022 continua valendo para quando a flag está desligada.

## 024 — Marcas por jogador, posições estimadas e redesign das páginas

- **Contexto:** o responsável pelo projeto pediu marcas por jogador na partida ao vivo, como as de lolprofile.net e porofessor.gg (duo, sequência de vitórias, main, autofill, invasor, laner agressivo), cores de status (bom, ruim, neutro), time azul à esquerda e vermelho à direita, barra superior de menu e um visual moderno como o de blitz.gg.
- **Decisão:** com `LIVE_GAME_STATS_ENABLED=true`, cada jogador ganha marcas calculadas sobre as 5 últimas ranqueadas da fila (a solo/duo fora das ranqueadas) e a maestria (CHAMPION-MASTERY-V4). Os critérios ficam em `TAG_RULES`, em `apps/web/src/lib/live-insights.ts`: duo com 2 ou mais partidas no mesmo time (com mais de um parceiro, uma marca só de grupo); sequência com 3 resultados iguais seguidos (ou a marca `hotStreak` da Riot); main quando o campeão é o de mais maestria ou aparece em 3 das partidas recentes; primeira vez sem maestria e pouca experiência abaixo de 10 mil pontos; autofill quando a posição estimada difere de uma posição com 60% ou mais das partidas; invasor com abate antes de a selva nascer em 40% ou mais das partidas; agressivo com 2 abates solo ou 7 abates e assistências no início, em média; farm, visão, mortes e participação em abates com réguas fixas; conta nova abaixo do nível 50; veterano, novo no elo e main banido. As marcas de estilo pedem pelo menos 3 partidas. Remakes (menos de 5 min) ficam fora. Sem a flag, a página mostra só o que a tela de carregamento do jogo mostra: campeão, feitiços, runas, Riot ID, banimentos e o elo da fila.
- **Decisão:** a posição de cada jogador é estimada pela distribuição de posições do campeão no patch (`champion_role_stats`), por Golpear e, com peso menor, por Curar, Exaustão e Teleporte. A melhor das 120 combinações por time vence. Os times ficam lado a lado, do topo ao suporte, para cada rival de rota ficar na mesma linha. O perfil de dano do time é estimado pelas notas de ataque e magia do Data Dragon.
- **Decisão:** visual novo com barra superior fixa (marca, Tier list, Ao vivo e busca), superfícies em azul-noite, dourado como marca, verde, vermelho e azul-acinzentado para status, cores por elo e fonte Barlow pelo `next/font`. Status nunca depende só da cor: cada marca tem seta ou ponto e o critério em texto para leitor de tela.
- **Consequência:** o custo por consulta continua em cerca de 82 chamadas: o Riot ID vem do próprio SPECTATOR-V5 (a busca por PUUID fica de reserva) e a maestria entra no lugar. A mesma partida pedida por dois jogadores em duo é buscada uma vez por requisição, e chamadas iguais em andamento são compartilhadas no cache. As marcas são heurísticas: o texto da página diz que posições, autofill e perfil de dano são estimativas. A decisão 023 continua valendo: a flag fica desligada em produção até a Riot aprovar esse uso.

## 025 — Builds e runas agregadas por patch, tiers na tier list e redesign do meta e do perfil

- **Contexto:** o responsável pelo projeto pediu o redesign da tier list, da página de campeão, do perfil e da home na linha da partida ao vivo (decisão 024), com builds e runas na página de campeão. A ingestão já guarda feitiços, runas e os itens finais de cada participante (decisão 018), mas não a timeline, então a ordem de compra não existe no banco. A taxa de banimento ficou fora porque os banimentos não são gravados. Depois, pediu a página de runas aberta, como no cliente, e a escolha entre as builds que também estão fortes.
- **Decisão:** uma build é a runa principal com um par de itens completos que terminaram a partida juntos; uma partida com três itens completos entra em três builds. O par foi escolhido pelos dados de br1 no patch 16.23: só 28% dos suportes terminam com três itens completos, e trios deixam a maioria das builds com 5 a 30 jogos, enquanto pares dão de 50 a 360 jogos nas builds principais. A tabela `champion_build_options` ([migration 0004](../packages/db/migrations/0004_build_options.sql), com RLS ligado como na decisão 019; [migration 0005](../packages/db/migrations/0005_champion_builds.sql) acrescenta a coluna `build`) tem uma linha por (região, patch, campeão, posição, build, tipo, ids), com jogos e vitórias. Os tipos são a build em si e, dentro dela, página de runas (11 ids: árvore e 4 runas principais, árvore e 2 secundárias, 3 fragmentos), par de feitiços (ordenado, porque a tecla não importa), bota e outros itens completos. A contagem roda numa consulta por patch no Postgres e guarda as 8 builds mais jogadas de cada campeão e posição e, em cada uma, 3 páginas, 2 pares de feitiços, 2 botas e 6 itens (`BUILD_OPTION_LIMITS`). O job `aggregate` recalcula as builds logo depois de `champion_role_stats`, numa transação própria por patch, e os inserts vão em partes de mil linhas, porque um patch passa de 65.535 parâmetros numa consulta só. A migration 0005 apaga as linhas do modelo anterior, que são derivadas e voltam na agregação seguinte.
- **Decisão:** os itens são classificados pelo `item.json` da versão do patch no Data Dragon ([packages/riot/src/ddragon.ts](../packages/riot/src/ddragon.ts)): só itens do Summoner's Rift, sem itens de campeão nem melhorias do Ornn. Bota é o que tem a tag Boots ou é feito de uma bota, acima de 300 de ouro (a bota básica fica de fora). Item completo custa pelo menos 2.000 de ouro, não é consumível nem amuleto e não vira outro item comprável. O worker guarda os grupos por patch em memória. Se o Data Dragon falhar, as builds do patch não são recalculadas e as linhas antigas ficam.
- **Decisão:** a página de campeão lista as builds da posição em duas ordens. "Mais fortes" ordena pelo limite de Wilson, com as builds de menos de 20 jogos no fim: com 3 vitórias em 3 jogos, o limite (44%) passaria à frente de uma build de 47% em 300 jogos. "Mais jogadas" ordena por jogos. A build escolhida e a ordem ficam na URL (`build` e `ordem`), então cada build tem link próprio e a troca funciona sem JavaScript. Ao lado da lista, a página de runas mais usada na build aparece aberta, com as duas árvores inteiras do `runesReforged.json` e as três fileiras de fragmentos, cujos ícones vêm de `perk-images/StatMods` do Data Dragon. As runas escolhidas ficam acesas na cor da árvore e as outras, apagadas; o leitor de tela recebe só a lista das escolhidas. A tier list passa a ter faixas por percentil do ranking de Wilson de cada posição: S nos 10% melhores, A nos 20% seguintes, B nos 30% seguintes, C nos 25% seguintes e D no resto. Campeões abaixo de 100 jogos ficam sem tier, e o mínimo vem de `MIN_SAMPLE_GAMES` em `@lol/shared/stats`, o mesmo do worker. A taxa de vitória das opções fica verde a partir de 52% e vermelha abaixo de 48%, e fica neutra com menos de 20 jogos. O perfil ganha marcas e um quadro de forma (resultados, K/M/A médio e posições) calculados sobre as partidas recentes que ele já busca, sem chamada nova à Riot.
- **Consequência:** sem a timeline, o par de itens da build mostra itens que terminaram juntos, não a ordem de compra. Partidas que acabam antes do segundo item completo ficam fora das builds. Ordem de habilidades, itens iniciais e ordem de compra ficaram para depois, por decisão do responsável: exigem a timeline (MATCH-V5), uma chamada a mais por partida, o que dobra a ingestão com a chave de desenvolvimento. Matchups continuam fora. O Supabase recebeu as migrations 0004 e 0005 e uma agregação local de br1 no patch 16.23: 565 linhas de campeão por posição e 32.939 opções de build em cerca de 11 s. Antes do deploy do site, as migrations 0004 e 0005 têm de rodar em produção, e o worker precisa de novo deploy para recalcular as builds de hora em hora. A decisão 020 deixava as faixas de tier para depois; esta decisão as define.
