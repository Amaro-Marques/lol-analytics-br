# lol-analytics-br

Site de analytics, estudo e consulta de builds meta para League of Legends, inspirado em OP.GG, Lolalytics e Porofessor.gg, usando a API oficial da Riot Games como fonte de dados.

> LoL Analytics BR não é endossado pela Riot Games e não reflete as opiniões da Riot Games ou de qualquer pessoa oficialmente envolvida na produção ou gerenciamento de League of Legends. League of Legends e Riot Games são marcas ou marcas registradas da Riot Games, Inc.

## Status

**Fases 0 a 6 mergeadas no `develop`:** ingestão, agregação por patch, site do meta, busca e perfil de invocador, e partida ao vivo. A partida ao vivo fica atrás de flags, desligadas por padrão. **Fase 7 (produção) em andamento:** o build de produção passa, e as páginas ganharam o novo visual, com tiers na tier list e builds, runas e ordem de habilidades na página de campeão. Faltam a hospedagem, a chave de produção da Riot e a medição de performance. O roteiro completo está em [docs/PROMPT.md](docs/PROMPT.md) e as decisões técnicas em [docs/DECISIONS.md](docs/DECISIONS.md).

## Requisitos

- Node.js 22.9 ou superior (o [.nvmrc](.nvmrc) indica 22).
- pnpm 12.26.0, fixado em `packageManager`. Instale com `corepack` ou diretamente.
- Docker, para Postgres e Redis locais.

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
pnpm dev:web
```

O site fica em http://localhost:3000. A API de saúde responde em `/api/health`.

## Build de produção

`pnpm build` precisa de `RIOT_API_KEY`, `DATABASE_URL` e `REDIS_URL` definidas, mesmo com valores fictícios. Sem elas, o build falha ao gerar a página 404 (`/_not-found`), que é estática e mostra o cabeçalho com o seletor de região, validado pelo env. O CI usa valores fictícios no mesmo papel ([ci.yml](.github/workflows/ci.yml)).

Depois de trocar `INGEST_REGIONS`, faça um novo build: o seletor da página 404 só muda com ele. Na Vercel, isso é um novo deploy.

## Comandos principais

| Comando                             | O que faz                                                |
| ----------------------------------- | -------------------------------------------------------- |
| `pnpm dev:web`                      | Site em modo de desenvolvimento                          |
| `pnpm dev:worker`                   | Worker de ingestão: precisa de Redis e Postgres no ar    |
| `pnpm build`                        | Build de produção do site                                |
| `pnpm check`                        | Formatação, lint, typecheck e testes                     |
| `pnpm test`                         | Testes unitários (Vitest)                                |
| `pnpm test:e2e`                     | Smoke E2E (Playwright). Exige Postgres e o build do site |
| `pnpm --filter @lol/db db:generate` | Gera a migration Drizzle depois de mudar o schema        |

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
  PROMPT.md     Roteiro do projeto
  DECISIONS.md  Decisões técnicas (contexto, decisão, consequência)
.claude/skills/ Skills do projeto (smart-commit, supabase-postgres, vercel-react, web-design-guidelines)
```

## Variáveis de ambiente

Todas estão documentadas em [.env.example](.env.example). São validadas com Zod no boot. Com um valor inválido, o boot mostra a lista de problemas e recusa a configuração. No site, o processo não encerra depois do erro (ver [Pendências conhecidas](#pendências-conhecidas)).

- `RIOT_API_KEY`: chave da Riot Developer Portal. Nunca commitar nem expor ao client.
- `DATABASE_URL`, `REDIS_URL`: conexões de Postgres e Redis.
- `INGEST_REGIONS`: regiões ingeridas e servidas pelo site, separadas por vírgula. Padrão `br1`. Os ids vêm de [packages/shared/src/regions.ts](packages/shared/src/regions.ts). O cluster `sea` está desligado até o roteamento ser confirmado (decisões 004 e 031).
  - Espaços, maiúsculas e ids repetidos são normalizados: `" BR1, kr ,br1"` vira `br1,kr`.
  - A primeira região da lista é o padrão do `/meta` e dos formulários de busca.
  - Id desconhecido, id desligado (cluster `sea`: `oc1`, `ph2`, `sg2`, `th2`, `tw2`, `vn2`) ou valor vazio: o boot falha com erro que cita `INGEST_REGIONS`.
  - Perfil e partida ao vivo de região fora da lista respondem 404, sem chamar a Riot. Na busca, região cadastrada mas não servida mostra "Região ainda não disponível"; id desconhecido mostra "Região indisponível".
- `INGEST_MIN_TIER`: elo mínimo para a ingestão (padrão `DIAMOND`).
- `LIVE_GAME_ENABLED`: liga a página de partida ao vivo (padrão `false`).
- `LIVE_GAME_STATS_ENABLED`: liga as estatísticas recentes, a maestria e as marcas por jogador (duo, sequência, main, autofill...) na partida ao vivo (padrão `false`). Elas não estão no cliente da partida: manter `false` em produção até a Riot aprovar esse uso (decisões 023 e 024).

Os parâmetros da ingestão e da agregação (profundidade, janela de partidas, intervalos, amostra mínima e concorrência) ficam em [apps/worker/src/config.ts](apps/worker/src/config.ts), para não crescer a lista de variáveis. Rode um único processo de worker por ambiente: o rate limit do cliente Riot fica em memória, e dois processos somariam o limite.

## Pendências conhecidas

Itens registrados, ainda não implementados:

- **Texto "Brasil" fixo.** Com outra região como padrão (por exemplo `INGEST_REGIONS=kr,br1`), a home, a tier list, a página de campeão e as descrições de metadados continuam dizendo "Brasil". Pontos: `apps/web/src/app/page.tsx`, `apps/web/src/app/meta/page.tsx`, `apps/web/src/app/meta/[champion]/[[...lane]]/page.tsx` e `apps/web/src/app/layout.tsx`.
- **Boot com `INGEST_REGIONS` inválida.** O erro aparece no log, mas o processo do site não encerra e a porta não abre. Visto com `next start` e `INGEST_REGIONS=oc1`. A validação roda em `apps/web/src/instrumentation.ts`.

## Qualidade

- CI em [.github/workflows/ci.yml](.github/workflows/ci.yml): formatação, lint, typecheck, testes e build.
- TypeScript em modo `strict`, ESLint e Prettier na raiz.
