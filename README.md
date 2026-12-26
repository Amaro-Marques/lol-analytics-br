# lol-analytics-br

Site de analytics, estudo e consulta de builds meta para League of Legends, inspirado em OP.GG, Lolalytics e Porofessor.gg, usando a API oficial da Riot Games como fonte de dados.

> LoL Analytics BR não é endossado pela Riot Games e não reflete as opiniões da Riot Games ou de qualquer pessoa oficialmente envolvida na produção ou gerenciamento de League of Legends. League of Legends e Riot Games são marcas ou marcas registradas da Riot Games, Inc.

## Status

**Fases 0 a 6 mergeadas no `develop`:** ingestão, agregação por patch, site do meta, busca e perfil de invocador, e partida ao vivo. A partida ao vivo fica atrás de flags, desligadas por padrão. **Fase 7 (produção) em andamento:** o site está no ar na Vercel, o build de produção passa e as páginas ganharam o novo visual, com tiers na tier list e builds, runas e ordem de habilidades na página de campeão. **O worker ainda não está hospedado:** sem ele, a coleta de partidas não roda sozinha. Também faltam a chave de produção da Riot e a medição de performance. As decisões técnicas estão em [docs/DECISIONS.md](docs/DECISIONS.md).

## Requisitos

- Node.js 22.9 ou superior (o [.nvmrc](.nvmrc) indica 22).
- pnpm 12.26.0, fixado em `packageManager`. Instale com `corepack` ou diretamente.
- Docker, para Postgres 17 e Redis 7 locais ([docker-compose.yml](docker-compose.yml)).

## Setup local

```powershell
Copy-Item .env.example .env
```

Preencha `RIOT_API_KEY` no `.env`. Depois:

```powershell
docker compose up -d
```

```powershell
pnpm install
```

```powershell
pnpm --filter @lol/db db:migrate
```

O comando acima cria as tabelas no banco de `DATABASE_URL`, que está no `.env`. **Escreve no banco**: rode só contra o Postgres local do Docker ou um banco de teste.

```powershell
pnpm dev:web
```

O site fica em http://localhost:3000. A API de saúde responde em `/api/health`.

## Build de produção

`pnpm build` não precisa de segredos: passa sem `RIOT_API_KEY`, `DATABASE_URL` e `REDIS_URL` (decisão 034). A página 404 é gerada por requisição, então o cabeçalho com o seletor de região não lê as variáveis no build. O job `check` do CI prova isso: roda o build com essas variáveis vazias ([ci.yml](.github/workflows/ci.yml)).

As variáveis são exigidas quando o site sobe. Com valor inválido ou ausente, o processo mostra o erro no log e encerra com código 1 (decisão 035). Na Vercel não há processo de longa duração: o erro aparece como erro de função a cada início, com a mensagem no log.

Para trocar `INGEST_REGIONS` ou outra variável, basta reiniciar o site. Na Vercel, a mudança só vale com um novo deploy: deploys antigos continuam com os valores que tinham.

## Comandos principais

| Comando                                           | O que faz                                                                                                                                                                                                                                                                         |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev:web`                                    | Site em modo de desenvolvimento                                                                                                                                                                                                                                                   |
| `pnpm dev:worker`                                 | Worker de ingestão: precisa de Redis e Postgres no ar. **Escreve** partidas no banco de `DATABASE_URL` e chama a Riot.                                                                                                                                                            |
| `pnpm build`                                      | Build de produção do site                                                                                                                                                                                                                                                         |
| `pnpm check`                                      | Formatação, lint, typecheck e testes                                                                                                                                                                                                                                              |
| `pnpm test`                                       | Testes do Vitest. Os projetos `redis` e `pg` só rodam com `REDIS_TEST_URL` e `PG_TEST_URL`; sem elas, são pulados com aviso.                                                                                                                                                      |
| `pnpm test:e2e`                                   | Smoke E2E (Playwright). Exige o build do site (`pnpm build`), Postgres e Redis 6.0 ou superior, porque um teste usa `SET ... KEEPTTL` (o compose usa 7). **Apaga e grava** dados de teste em `E2E_DATABASE_URL` (padrão `lol_analytics_e2e`): use um banco descartável.           |
| `pnpm --filter @lol/db db:generate`               | Gera a migration Drizzle depois de mudar o schema. Só grava arquivos em `packages/db/migrations`, não mexe no banco.                                                                                                                                                              |
| `pnpm --filter @lol/db db:migrate`                | **Escreve no banco:** aplica as migrations no `DATABASE_URL`. Rode só contra o banco local ou um banco de teste.                                                                                                                                                                  |
| `pnpm --filter @lol/worker backfill:skill-orders` | **Escreve no banco e chama a Riot:** preenche a ordem de habilidades das partidas que ainda não têm e zera as marcas de agregação da região, para a próxima agregação refazer as builds. Idempotente: se parar no meio, ou se uma agregação estiver rodando ao fim, rode de novo. |
| `pnpm --filter @lol/worker purge:matches`         | Simula a limpeza das partidas brutas dos patches antigos. **Apaga no banco** só com `--apply --expect-matches=<total>`. Pare o worker antes de `--apply`. O Postgres reaproveita o espaço, mas o tamanho mostrado no Supabase pode não cair logo.                                 |

## Estrutura

```text
apps/
  web/          Next.js (App Router, Tailwind v4): UI e route handlers
  worker/       Ingestão da Riot API e agregação por patch, em BullMQ
packages/
  shared/       Registro de regiões, elos, roles, validação de env (Zod) e fórmulas de estatística
  db/           Schema Drizzle e migrations do Postgres
  riot/         Cliente da Riot API: rate limit por região, retry, prioridade e schemas Zod
docs/
  DECISIONS.md  Decisões técnicas (contexto, decisão, consequência)
.claude/skills/ Skills do projeto (redis-connections, redis-core, smart-commit, supabase-postgres-best-practices, vercel-react-best-practices, web-design-guidelines)
```

## Variáveis de ambiente

Todas estão documentadas em [.env.example](.env.example). São validadas com Zod no boot. Com um valor inválido, o boot mostra a lista de problemas e o site encerra com código 1.

- `RIOT_API_KEY`: chave da Riot Developer Portal. Nunca commitar nem expor ao client.
- `DATABASE_URL`: conexão de Postgres. Aceita protocolo `postgres:` ou `postgresql:`; outro protocolo faz o boot falhar.
- `REDIS_URL`: conexão de Redis. Ela guarda o cache do perfil e da partida ao vivo, guarda o intervalo do botão Atualizar, é a fila do worker (BullMQ, [apps/worker/src/index.ts](apps/worker/src/index.ts)) e guarda o limite compartilhado da Riot. O site e o worker precisam apontar o limite para o mesmo Redis. Aceita protocolo `redis:` ou `rediss:` (use `rediss:`, com TLS, em produção). Obrigatória: sem ela, com URL inválida ou com outro protocolo, o site não sobe (decisões 005 e 035). Se o Redis cair depois que o site subiu:
  - a página do perfil segue: busca na Riot e guarda o perfil por 10 minutos no cache do Next, no lugar do Redis. Nada é gravado no Redis;
  - o botão Atualizar não chama a Riot e mostra "Atualização indisponível agora.", porque não consegue impor o intervalo de 2 minutos;
  - a partida ao vivo (com `LIVE_GAME_ENABLED=true`) não tem cache do Next: consulta a Riot direto;
  - enquanto a primeira conexão ainda está abrindo, a página espera no máximo 400 ms por ela. Depois que o Redis caiu, não espera (decisão 028).
- `RIOT_LIMIT_REDIS_URL`: opcional, só o worker. Redis do limite da Riot, com protocolo `redis:` ou `rediss:`. Ausente ou vazia, o worker usa `REDIS_URL`. Serve quando a fila BullMQ fica num Redis e o site em outro: o limite tem de ser o mesmo Redis do site.
- `INGEST_REGIONS`: regiões ingeridas e servidas pelo site, separadas por vírgula. Padrão `br1`. Os ids vêm de [packages/shared/src/regions.ts](packages/shared/src/regions.ts). O cluster `sea` está desligado até o roteamento ser confirmado (decisões 004 e 031).
  - Espaços, maiúsculas e ids repetidos são normalizados: `" BR1, kr ,br1"` vira `br1,kr`.
  - A primeira região da lista é o padrão do `/meta` e dos formulários de busca. Ela também define o nome da região exibido na home, no `/meta`, na página de campeão e nos metadados: com `br1` aparece "Brasil"; com `kr,br1`, "Coreia do Sul".
  - Id desconhecido, id desligado (cluster `sea`: `oc1`, `ph2`, `sg2`, `th2`, `tw2`, `vn2`) ou valor vazio: o boot falha com erro que cita `INGEST_REGIONS`.
  - Perfil e partida ao vivo de região fora da lista respondem 404, sem chamar a Riot. Na busca, região cadastrada mas não servida mostra "Região ainda não disponível"; id desconhecido mostra "Região indisponível".
  - O worker ignora job de região fora da lista e, no boot, remove os agendadores `seed-*` e `aggregate-*` das regiões retiradas.
- `INGEST_MIN_TIER`: elo mínimo para a ingestão (padrão `DIAMOND`).
- `LIVE_GAME_ENABLED`: liga a página de partida ao vivo (padrão `false`).
- `LIVE_GAME_STATS_ENABLED`: liga as estatísticas recentes, a maestria e as marcas por jogador (duo, sequência, main, autofill...) na partida ao vivo (padrão `false`). Elas não estão no cliente da partida: manter `false` em produção até a Riot aprovar esse uso (decisões 023 e 024).
- `E2E`: só `1` libera `RIOT_API_BASE_URL` local. Não vale na Vercel (`VERCEL=1`): o boot e o build falham. O worker recusa `E2E=1` sempre (decisão 043).
- As leituras do meta no site têm teto de 8 s por consulta. O worker não tem esse teto (decisão 043).

Os parâmetros da ingestão e da agregação (profundidade, janela de partidas, intervalos, amostra mínima e concorrência) ficam em [apps/worker/src/config.ts](apps/worker/src/config.ts), para não crescer a lista de variáveis. Site e worker precisam apontar o limite da Riot para o mesmo Redis (`REDIS_URL` no site; `RIOT_LIMIT_REDIS_URL` ou `REDIS_URL` no worker).

## Atualizar o perfil

O botão **Atualizar**, na página de um jogador, busca de novo na Riot os dados desse jogador: nível, elos (solo/duo e flex), partidas recentes e campeões mais jogados. A tela muda no mesmo lugar, sem trocar de página. Os outros jogadores não são atualizados.

- **Intervalo:** cada jogador pode ser atualizado a cada 2 minutos. O limite fica no servidor e vale para todos os visitantes, não só para quem clicou. O intervalo conta as tentativas: uma atualização que falhou também espera os 2 minutos. Um perfil carregado há menos de 2 minutos também espera. Dentro do intervalo, o botão diz a partir de que horário (de Brasília) dá para atualizar de novo.
- **Quando busca:** só o clique força uma busca antes de o cache vencer. Carregar a página, inclusive por um robô, usa o perfil em cache e só consulta a Riot quando não há perfil guardado ou ele passou dos 10 minutos.
- **Custo:** com o perfil ainda em cache, uma atualização faz 4 chamadas à Riot, mais uma por partida nova. As partidas que já estão no perfil não são buscadas de novo. Se o cache já venceu, busca tudo de novo: cerca de 24 chamadas.
- **Cache:** o perfil atualizado fica no Redis por 10 minutos.
- **Falha:** se a Riot falhar ou limitar, os dados que já estavam na tela continuam, com um aviso do motivo. Uma partida nova com falha passageira também cancela a atualização. Partida que a Riot não devolve (erro 404 ou resposta fora do formato) não cancela: a página mostra quantas partidas ficaram de fora.
- **Teto por visitante:** fora do cache, cada visitante pode abrir 4 perfis, atualizar 5 vezes e consultar 6 partidas ao vivo a cada 2 minutos. Perfil já em cache abre mesmo com o teto estourado. Links para perfil e partida ao vivo não pré-carregam: só o clique conta. Sem Redis, esse teto não vale. Detalhes na [decisão 040](docs/DECISIONS.md).

Detalhes e motivos estão na [decisão 036](docs/DECISIONS.md).

## Qualidade

- CI em [.github/workflows/ci.yml](.github/workflows/ci.yml), a cada push em `master` ou `develop` e em cada pull request, com dois jobs:
  - `check`: formatação, lint, typecheck, testes (com Redis 7) e build do site sem segredos.
  - `e2e`: teste do projeto `pg` (com Postgres 17 e Redis 7), build do site e smoke do Playwright.
- TypeScript em modo `strict`, ESLint e Prettier na raiz.
