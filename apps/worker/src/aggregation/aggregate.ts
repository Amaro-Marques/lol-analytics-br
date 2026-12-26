import {
  countBuildOptions,
  countChampionRoles,
  countSkillOptions,
  listPatchFingerprints,
  type PatchFingerprint,
  replaceChampionBuildOptions,
  replaceChampionRoleStats,
} from "@lol/db/aggregation";
import {
  AGGREGATE_KIND,
  getIngestionCursor,
  PURGED_AGGREGATE_CURSOR,
  setAggregateCursorIfNotPurged,
  type Database,
} from "@lol/db/ingestion";
import { buildChampionBuildOptions, buildChampionRoleStats } from "./build";
import type { ItemGroupsLoader } from "./items";
import { createWorkerLogger } from "../log";

const logger = createWorkerLogger("aggregate");

/**
 * Sobe quando a fórmula ou a contagem da agregação mudar. Entra no marco de cada patch: um
 * valor diferente faz a próxima rodada recalcular, mesmo sem partida nova.
 */
export const AGGREGATION_VERSION = 1;

export interface AggregateResult {
  readonly patches: readonly {
    readonly patch: string;
    readonly rows: number;
    /** Opções de build gravadas, ou null quando o patch ficou sem builds novas. */
    readonly buildOptions: number | null;
  }[];
  /** Patches cujo marco já batia com a impressão digital: nada foi regravado. */
  readonly skipped: readonly string[];
}

/** Ganchos só para testes. Produção não passa isto. */
export interface AggregateHooks {
  /** Roda depois de ler a impressão digital e antes de contar o patch. */
  readonly beforeCount?: (patch: string) => Promise<void>;
}

/** Marco gravado em `ingestion_state.cursor` para um patch. */
export function aggregationMark(
  minSampleGames: number,
  fingerprint: PatchFingerprint,
  version: number = AGGREGATION_VERSION,
): string {
  return `v${version}|${minSampleGames}|${fingerprint.matchCount}|${fingerprint.maxIngestedAt}`;
}

/**
 * Recalcula as tabelas agregadas dos patches da região que mudaram. Cada patch é substituído numa
 * transação, então reexecutar a agregação não duplica linhas nem deixa um patch pela metade.
 *
 * A impressão digital (versão, amostra mínima, total de partidas e última ingestão) é lida antes
 * de contar. Se o marco gravado for igual, o patch é pulado. O marco só é gravado no fim, e só
 * quando o Data Dragon respondeu: assim uma partida que entra no meio, ou uma falha nas builds,
 * faz a próxima rodada recalcular. Repetir é seguro; perder não é.
 *
 * As builds dependem dos itens do Data Dragon. Se ele não responder, as builds do patch ficam como
 * estavam (em vez de perder botas e itens) e a próxima agregação tenta de novo. A ordem de
 * habilidades vai na mesma tabela e é recalculada junto com as builds.
 */
export async function aggregateRegion(
  db: Database,
  region: string,
  minSampleGames: number,
  itemGroups: ItemGroupsLoader,
  hooks: AggregateHooks = {},
): Promise<AggregateResult> {
  const fingerprints = await listPatchFingerprints(db, region);
  const results: AggregateResult["patches"][number][] = [];
  const skipped: string[] = [];

  for (const fingerprint of fingerprints) {
    const { patch } = fingerprint;
    const stored = await getIngestionCursor(db, region, AGGREGATE_KIND, patch);
    // Patch limpo fica de fora mesmo que voltem partidas ou que a versão da agregação mude.
    if (stored === PURGED_AGGREGATE_CURSOR) {
      skipped.push(patch);
      continue;
    }
    const mark = aggregationMark(minSampleGames, fingerprint);
    if (stored === mark) {
      skipped.push(patch);
      continue;
    }

    if (hooks.beforeCount !== undefined) await hooks.beforeCount(patch);

    const counts = await countChampionRoles(db, region, patch);
    const rows = buildChampionRoleStats({ region, patch, counts, minSampleGames });
    await replaceChampionRoleStats(db, region, patch, rows);

    let buildOptions: number | null = null;
    const items = await itemGroups(patch);
    if (items !== null) {
      const options = buildChampionBuildOptions(region, patch, [
        ...(await countBuildOptions(db, region, patch, items)),
        ...(await countSkillOptions(db, region, patch)),
      ]);
      await replaceChampionBuildOptions(db, region, patch, options);
      buildOptions = options.length;
      // Grava a impressão lida antes de contar, não uma leitura nova: partida que entrou no
      // meio fica de fora do marco e a próxima rodada recalcula.
      await setAggregateCursorIfNotPurged(db, region, patch, mark);
    }

    results.push({ patch, rows: rows.length, buildOptions });
  }

  if (skipped.length > 0) {
    logger.info({ region, skipped }, "Patches sem mudança; agregação pulada");
  }

  return { patches: results, skipped };
}
