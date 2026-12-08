import type { ItemGroups } from "@lol/db/aggregation";
import { loadItemGroups } from "@lol/riot/ddragon";

/** Itens completos e botas de um patch, ou null quando o Data Dragon não respondeu. */
export type ItemGroupsLoader = (patch: string) => Promise<ItemGroups | null>;

/**
 * Carrega os grupos de itens de cada patch uma vez por processo: os dados de um patch não mudam.
 * Uma falha não fica em cache, então a próxima agregação tenta de novo.
 */
export function createItemGroupsLoader(
  onError: (patch: string, error: unknown) => void,
  load: (patch: string) => Promise<ItemGroups> = loadItemGroups,
): ItemGroupsLoader {
  const cache = new Map<string, ItemGroups>();
  return async (patch) => {
    const cached = cache.get(patch);
    if (cached !== undefined) return cached;
    try {
      const groups = await load(patch);
      cache.set(patch, groups);
      return groups;
    } catch (error) {
      onError(patch, error);
      return null;
    }
  };
}
