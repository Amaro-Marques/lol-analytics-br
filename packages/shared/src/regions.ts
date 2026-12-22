/**
 * Registro central de regiões (plataformas) da Riot.
 *
 * - `id` é o valor de plataforma usado no host da API (ex.: `br1` -> br1.api.riotgames.com).
 * - `routing` é o cluster de roteamento regional usado por endpoints regionais
 *   (ACCOUNT-V1, MATCH-V5...): americas, asia, europe ou sea.
 * - `enabled` é a trava de código: só fica ligado o que tem cluster e limites conferidos.
 *   O cluster `sea` permanece desligado até a confirmação do roteamento (decisão 004).
 *   Para o site atender uma região habilitada, inclua o id em `INGEST_REGIONS` (decisão 031).
 *
 * Lista de plataformas conferida na documentação oficial (developer.riotgames.com/docs/lol)
 * em 2026-12-05. O mapeamento plataforma -> cluster segue a documentação de roteamento e
 * deve ser reconferido no Reference antes da Fase 1. Ver docs/DECISIONS.md.
 */

export type RoutingCluster = "americas" | "asia" | "europe" | "sea";

export interface Region {
  readonly id: string;
  readonly label: string;
  /** Artigo que o nome pede em português ("no Brasil", "na Turquia"); `null`, sem artigo. */
  readonly article: "o" | "a" | "as" | null;
  readonly routing: RoutingCluster;
  readonly enabled: boolean;
}

export const REGIONS = {
  br1: { id: "br1", label: "Brasil", article: "o", routing: "americas", enabled: true },
  la1: { id: "la1", label: "LATAM Norte", article: "a", routing: "americas", enabled: true },
  la2: { id: "la2", label: "LATAM Sul", article: "a", routing: "americas", enabled: true },
  na1: { id: "na1", label: "América do Norte", article: "a", routing: "americas", enabled: true },
  kr: { id: "kr", label: "Coreia do Sul", article: "a", routing: "asia", enabled: true },
  jp1: { id: "jp1", label: "Japão", article: "o", routing: "asia", enabled: true },
  euw1: { id: "euw1", label: "Europa Oeste", article: "a", routing: "europe", enabled: true },
  eun1: { id: "eun1", label: "Europa Nordeste", article: "a", routing: "europe", enabled: true },
  tr1: { id: "tr1", label: "Turquia", article: "a", routing: "europe", enabled: true },
  ru: { id: "ru", label: "Rússia", article: "a", routing: "europe", enabled: true },
  oc1: { id: "oc1", label: "Oceania", article: "a", routing: "sea", enabled: false },
  ph2: { id: "ph2", label: "Filipinas", article: "as", routing: "sea", enabled: false },
  sg2: { id: "sg2", label: "Singapura", article: null, routing: "sea", enabled: false },
  th2: { id: "th2", label: "Tailândia", article: "a", routing: "sea", enabled: false },
  tw2: { id: "tw2", label: "Taiwan", article: null, routing: "sea", enabled: false },
  vn2: { id: "vn2", label: "Vietnã", article: "o", routing: "sea", enabled: false },
} as const satisfies Record<string, Region>;

export type RegionId = keyof typeof REGIONS;

/** Todos os ids cadastrados, na ordem do registro. */
export const REGION_IDS = Object.keys(REGIONS) as [RegionId, ...RegionId[]];

/** Ids com `enabled: true`. Só estes são aceitos em `INGEST_REGIONS`. */
export const ENABLED_REGION_IDS = REGION_IDS.filter((id) => REGIONS[id].enabled) as [
  RegionId,
  ...RegionId[],
];

export function isRegionId(value: string): value is RegionId {
  return Object.hasOwn(REGIONS, value);
}

export function getRegion(id: RegionId): Region {
  return REGIONS[id];
}

/** "no Brasil", "na Coreia do Sul", "nas Filipinas", "em Taiwan". */
export function regionIn(id: RegionId): string {
  const { article, label } = REGIONS[id];
  return `${article === null ? "em" : `n${article}`} ${label}`;
}

/** "do Brasil", "da Coreia do Sul", "das Filipinas", "de Taiwan". */
export function regionOf(id: RegionId): string {
  const { article, label } = REGIONS[id];
  return `${article === null ? "de" : `d${article}`} ${label}`;
}
