import {
  countBuildOptions,
  countChampionRoles,
  countSkillOptions,
  listPatches,
  replaceChampionBuildOptions,
  replaceChampionRoleStats,
} from "@lol/db/aggregation";
import type { Database } from "@lol/db/ingestion";
import { buildChampionBuildOptions, buildChampionRoleStats } from "./build";
import type { ItemGroupsLoader } from "./items";

export interface AggregateResult {
  readonly patches: readonly {
    readonly patch: string;
    readonly rows: number;
    /** Opções de build gravadas, ou null quando o patch ficou sem builds novas. */
    readonly buildOptions: number | null;
  }[];
}

/**
 * Recalcula as tabelas agregadas de todos os patches da região. Cada patch é substituído numa
 * transação, então reexecutar a agregação não duplica linhas nem deixa um patch pela metade.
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
): Promise<AggregateResult> {
  const patches = await listPatches(db, region);
  const results: AggregateResult["patches"][number][] = [];

  for (const patch of patches) {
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
    }

    results.push({ patch, rows: rows.length, buildOptions });
  }

  return { patches: results };
}
