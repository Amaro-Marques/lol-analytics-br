/**
 * Data Dragon, o CDN público de dados estáticos da Riot (sem chave). Aqui ficam a escolha da
 * versão de um patch e a classificação dos itens que a agregação de builds usa.
 */
import { z } from "zod";

export const DDRAGON_URL = "https://ddragon.leagueoflegends.com";

/** Summoner's Rift no campo `maps` do item.json. */
const SUMMONERS_RIFT = "11";

/** Itens completos custam pelo menos isso; itens épicos, iniciais e de suporte custam menos. */
export const COMPLETED_ITEM_MIN_GOLD = 2000;

/** Bota básica (1001) custa 300 e não é uma escolha de build. */
const BASIC_BOOTS_MAX_GOLD = 300;

/**
 * Versão do Data Dragon para um patch (ex.: "16.23" vira "16.23.1"). Usa a primeira versão que
 * casa com o patch. Se nenhuma casar, usa a primeira da lista, que é a mais recente.
 */
export function versionForPatch(versions: readonly string[], patch: string): string | undefined {
  return (
    versions.find((version) => version === patch || version.startsWith(`${patch}.`)) ?? versions[0]
  );
}

const itemSchema = z.object({
  into: z.array(z.string()).optional(),
  from: z.array(z.string()).optional(),
  gold: z.object({ total: z.number(), purchasable: z.boolean() }),
  tags: z.array(z.string()).optional(),
  maps: z.record(z.string(), z.boolean()).optional(),
  requiredChampion: z.string().optional(),
  requiredAlly: z.string().optional(),
});

type ItemJson = z.infer<typeof itemSchema>;

/** Um item fora do formato vira undefined e fica de fora, sem derrubar a lista. */
const itemFileSchema = z.object({
  data: z.record(z.string(), itemSchema.optional().catch(undefined)),
});

/** Itens que a contagem de builds separa: completos e botas. */
export interface ItemGroups {
  readonly completed: readonly number[];
  readonly boots: readonly number[];
}

/**
 * Separa itens completos e botas do item.json. Considera só itens do Summoner's Rift, sem itens de
 * campeão (Gangplank, Kalista) nem melhorias do Ornn.
 * - Bota: tem a tag Boots, ou é feita de uma bota (as botas de nível 3 vêm sem a tag).
 * - Completo: custa pelo menos COMPLETED_ITEM_MIN_GOLD e não vira outro item comprável. Itens que
 *   se transformam (Manamune em Muramana) contam nas duas formas. Consumíveis e amuletos ficam de
 *   fora.
 */
export function itemGroupsFrom(file: unknown): ItemGroups {
  const items = new Map<string, ItemJson>();
  for (const [id, item] of Object.entries(itemFileSchema.parse(file).data)) {
    if (item !== undefined) items.set(id, item);
  }

  const hasTag = (item: ItemJson | undefined, tag: string) => item?.tags?.includes(tag) ?? false;
  const isBootsItem = (item: ItemJson) =>
    hasTag(item, "Boots") || (item.from ?? []).some((id) => hasTag(items.get(id), "Boots"));
  const purchasable = (id: string) => items.get(id)?.gold.purchasable ?? false;

  const completed: number[] = [];
  const boots: number[] = [];
  for (const [id, item] of items) {
    const onRift = item.maps?.[SUMMONERS_RIFT] === true;
    if (!onRift || item.requiredChampion !== undefined || item.requiredAlly !== undefined) continue;

    if (isBootsItem(item)) {
      if (item.gold.total > BASIC_BOOTS_MAX_GOLD) boots.push(Number(id));
      continue;
    }

    const special = hasTag(item, "Consumable") || hasTag(item, "Trinket");
    const upgradesFurther = (item.into ?? []).some(purchasable);
    if (!special && !upgradesFurther && item.gold.total >= COMPLETED_ITEM_MIN_GOLD) {
      completed.push(Number(id));
    }
  }

  const byId = (a: number, b: number) => a - b;
  return { completed: completed.sort(byId), boots: boots.sort(byId) };
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Baixa o item.json da versão do patch e separa os grupos. Lança erro se o Data Dragon falhar. */
export async function loadItemGroups(patch: string, fetchImpl: Fetch = fetch): Promise<ItemGroups> {
  const getJson = async (url: string) => {
    const response = await fetchImpl(url);
    if (!response.ok) throw new Error(`Data Dragon respondeu ${response.status} em ${url}`);
    return response.json();
  };

  const versions = z.array(z.string()).parse(await getJson(`${DDRAGON_URL}/api/versions.json`));
  const version = versionForPatch(versions, patch);
  if (version === undefined) throw new Error("Data Dragon sem versões");

  return itemGroupsFrom(await getJson(`${DDRAGON_URL}/cdn/${version}/data/en_US/item.json`));
}
