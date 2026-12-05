import { countChampionRoles, listPatches, replaceChampionRoleStats } from "@lol/db/aggregation";
import type { Database } from "@lol/db/ingestion";
import { buildChampionRoleStats } from "./build";

export interface AggregateResult {
  readonly patches: readonly { readonly patch: string; readonly rows: number }[];
}

/**
 * Recalcula as tabelas agregadas de todos os patches da região. Cada patch é substituído numa
 * transação, então reexecutar a agregação não duplica linhas nem deixa um patch pela metade.
 */
export async function aggregateRegion(
  db: Database,
  region: string,
  minSampleGames: number,
): Promise<AggregateResult> {
  const patches = await listPatches(db, region);
  const results: { patch: string; rows: number }[] = [];

  for (const patch of patches) {
    const counts = await countChampionRoles(db, region, patch);
    const rows = buildChampionRoleStats({ region, patch, counts, minSampleGames });
    await replaceChampionRoleStats(db, region, patch, rows);
    results.push({ patch, rows: rows.length });
  }

  return { patches: results };
}
