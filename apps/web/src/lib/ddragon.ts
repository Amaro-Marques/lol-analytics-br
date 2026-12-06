/**
 * Nomes e ícones dos campeões pelo Data Dragon, o CDN público da Riot (sem chave). Os dados
 * vêm de uma versão do patch e são cacheados pelo Next por um dia.
 * Uso conforme a documentação do Data Dragon; o site exibe o aviso de não endosso no rodapé.
 */

const DDRAGON = "https://ddragon.leagueoflegends.com";
const REVALIDATE_SECONDS = 24 * 60 * 60;
const LOCALE = "pt_BR";

export interface ChampionInfo {
  readonly name: string;
  readonly title: string;
  /** URL do ícone quadrado do campeão. */
  readonly icon: string;
}

interface ChampionJson {
  readonly data: Record<
    string,
    {
      readonly key: string;
      readonly name: string;
      readonly title: string;
      readonly image: { readonly full: string };
    }
  >;
}

/**
 * Versão do Data Dragon para um patch (ex.: "16.23" vira "16.23.1"). Usa a primeira versão que
 * casa com o patch. Se nenhuma casar, usa a primeira da lista, que é a mais recente.
 */
export function versionForPatch(versions: readonly string[], patch: string): string | undefined {
  return (
    versions.find((version) => version === patch || version.startsWith(`${patch}.`)) ?? versions[0]
  );
}

/**
 * Índice de campeões por id numérico (o `key` do champion.json, o mesmo id da API da Riot).
 * Se o Data Dragon estiver fora, devolve um mapa vazio e a página mostra o id no lugar do nome.
 */
export async function loadChampionIndex(patch: string): Promise<Map<number, ChampionInfo>> {
  try {
    const versions = await fetchJson<string[]>(`${DDRAGON}/api/versions.json`);
    const version = versionForPatch(versions, patch);
    if (version === undefined) return new Map();

    const champions = await fetchJson<ChampionJson>(
      `${DDRAGON}/cdn/${version}/data/${LOCALE}/champion.json`,
    );
    const index = new Map<number, ChampionInfo>();
    for (const champion of Object.values(champions.data)) {
      index.set(Number(champion.key), {
        name: champion.name,
        title: champion.title,
        icon: `${DDRAGON}/cdn/${version}/img/champion/${champion.image.full}`,
      });
    }
    return index;
  } catch (error) {
    console.warn("Data Dragon indisponível; mostrando ids no lugar dos nomes.", error);
    return new Map();
  }
}

/**
 * Índice da versão mais recente do Data Dragon, para telas sem um patch de referência. Passar um
 * patch vazio cai no fallback de `versionForPatch`, que usa a primeira versão da lista.
 */
export function loadLatestChampionIndex(): Promise<Map<number, ChampionInfo>> {
  return loadChampionIndex("");
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { next: { revalidate: REVALIDATE_SECONDS } });
  if (!response.ok) {
    throw new Error(`Data Dragon respondeu ${response.status} em ${url}`);
  }
  return (await response.json()) as T;
}
