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
- **Pendência, antes da Fase 1:** a página oficial traz os hosts de cada cluster, mas não a tabela plataforma → cluster. O mapeamento usado (americas: `br1`, `la1`, `la2`, `na1`; asia: `kr`, `jp1`; europe: `euw1`, `eun1`, `tr1`, `ru`; sea: `oc1`, `ph2`, `sg2`, `th2`, `tw2`, `vn2`) veio de fontes de terceiros. Confirmar no Reference de ACCOUNT-V1 e MATCH-V5.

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

## 011 — Vitest 5 com um config na raiz

- **Decisão:** [vitest.config.ts](../vitest.config.ts) cobre `packages/*/src` e `apps/*/src`. Os testes da Fase 0 cobrem o registro de regiões e a validação de env.
- **Consequência:** os testes unitários do rate limiter e do parser da Riot (Fase 1) entram no mesmo config.

## 012 — Repositório em SHA-256 exige `GIT_DEFAULT_HASH` no CI

- **Contexto:** o repositório usa `extensions.objectformat=sha256`. O `git init` do runner cria SHA-1 por padrão, e o `actions/checkout@v4` falhava com `couldn't find remote ref`, mesmo com a ref de merge existindo.
- **Decisão:** o job do CI define `GIT_DEFAULT_HASH: sha256` ([ci.yml](../.github/workflows/ci.yml)). Assim o checkout cria um repositório compatível sem trocar de action.
- **Consequência:** ferramentas locais que criem repositórios novos com outro formato não se comunicam com este remoto. Ao clonar, confirme `git rev-parse --show-object-format` com resultado `sha256`.
