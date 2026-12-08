/**
 * Funções puras da tela de meta: ordenação, agrupamento e formatação. Não importam o banco,
 * então podem ser testadas sem conexão.
 */
import { wilsonLowerBound } from "@lol/shared/stats";

/** Linha de estatística de um campeão numa posição, já convertida para número. */
export interface StatRow {
  readonly role: string;
  readonly championId: number;
  readonly games: number;
  readonly wins: number;
  /** Vitórias / jogos, entre 0 e 1. */
  readonly winRate: number;
  /** Fração dos jogos da posição em que o campeão foi escolhido, entre 0 e 1. */
  readonly pickRate: number;
  /** Limite inferior de Wilson (95%). Nulo abaixo do mínimo de amostra. */
  readonly wilsonLower: number | null;
}

/** Ordem fixa das posições na tela. */
export const ROLE_ORDER = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;

export const ROLE_LABELS: Readonly<Record<string, string>> = {
  TOP: "Topo",
  JUNGLE: "Selva",
  MIDDLE: "Meio",
  BOTTOM: "Atirador",
  UTILITY: "Suporte",
};

/** Cabeçalho da coluna do limite inferior na tier list. */
export const TIER_FLOOR_LABEL = "Piso";

/** Tooltip (atributo title) da coluna Piso. O texto é o que o leitor vê ao passar o mouse. */
export const TIER_FLOOR_TOOLTIP = "menor taxa de vitória ainda compatível com os jogos, a 95%";

/**
 * Ordena para a tier list: as combinações com limite de Wilson vêm primeiro, do maior para o
 * menor. Depois vêm as de amostra abaixo do mínimo, das com mais jogos para as com menos.
 */
export function rankRows(rows: readonly StatRow[]): StatRow[] {
  return [...rows].sort((a, b) => {
    const wilsonA = a.wilsonLower;
    const wilsonB = b.wilsonLower;
    if (wilsonA !== null && wilsonB !== null) {
      return wilsonB - wilsonA || a.championId - b.championId;
    }
    if (wilsonA !== null) return -1;
    if (wilsonB !== null) return 1;
    return b.games - a.games || a.championId - b.championId;
  });
}

/** Agrupa por posição, na ordem de ROLE_ORDER, com cada grupo já ranqueado. */
export function groupByRole(rows: readonly StatRow[]): Array<{ role: string; rows: StatRow[] }> {
  return ROLE_ORDER.map((role) => ({
    role,
    rows: rankRows(rows.filter((row) => row.role === role)),
  })).filter((group) => group.rows.length > 0);
}

const percentFormat = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Percentual com uma casa decimal, a partir de uma fração entre 0 e 1. */
export function formatPercent(fraction: number): string {
  return percentFormat.format(fraction);
}

/** Limite de Wilson como percentual, ou traço quando a amostra é insuficiente. */
export function formatWilson(value: number | null): string {
  return value === null ? "—" : formatPercent(value);
}

/** Rótulo da amostra: suficiente quando o limite de Wilson existe. */
export function sampleLabel(row: StatRow): string {
  return row.wilsonLower === null ? "Abaixo do mínimo" : "Suficiente";
}

/** Posição a mostrar: a pedida na URL, se tiver dados, ou a primeira disponível. */
export function selectedRole(requested: string | undefined, available: readonly string[]) {
  const upper = requested?.toUpperCase();
  return upper !== undefined && available.includes(upper) ? upper : available[0];
}

export type Tier = "S" | "A" | "B" | "C" | "D";

/**
 * Faixas de tier pela posição no ranking de Wilson da posição: S são os 10% melhores, A os 20%
 * seguintes, B os 30% seguintes, C os 25% seguintes e D o resto. Campeões abaixo da amostra
 * mínima ficam sem tier.
 */
export const TIER_BANDS: readonly { readonly tier: Tier; readonly upTo: number }[] = [
  { tier: "S", upTo: 0.1 },
  { tier: "A", upTo: 0.3 },
  { tier: "B", upTo: 0.6 },
  { tier: "C", upTo: 0.85 },
  { tier: "D", upTo: 1 },
];

export interface TieredRow extends StatRow {
  /** Posição no ranking da posição (1 é o melhor), ou null abaixo da amostra mínima. */
  readonly rank: number | null;
  readonly tier: Tier | null;
}

/** Ranqueia as linhas de uma posição e dá o tier de cada uma. */
export function tierRows(rows: readonly StatRow[]): TieredRow[] {
  const ranked = rankRows(rows);
  const sufficient = ranked.filter((row) => row.wilsonLower !== null).length;
  return ranked.map((row, index) => {
    if (row.wilsonLower === null) return { ...row, rank: null, tier: null };
    const share = index / sufficient;
    const band = TIER_BANDS.find((item) => share < item.upTo) ?? TIER_BANDS[TIER_BANDS.length - 1];
    return { ...row, rank: index + 1, tier: band?.tier ?? "D" };
  });
}

/** Faixa de cor da taxa de vitória no meta. */
export type MetaTone = "good" | "bad" | "neutral";

/** Abaixo disso, a taxa de uma opção oscila demais para ganhar cor. */
export const META_TONE_MIN_GAMES = 20;

/**
 * Verde a partir de 52%, vermelho abaixo de 48%: a faixa do meio é empate técnico no meta. Com
 * poucos jogos, fica neutro.
 */
export function metaWinRateTone(winRate: number, games: number): MetaTone {
  if (games < META_TONE_MIN_GAMES) return "neutral";
  if (winRate >= 0.52) return "good";
  if (winRate < 0.48) return "bad";
  return "neutral";
}

/** Opção de build lida do banco. `ids` segue o formato do tipo (ver o schema do banco). */
export interface BuildOptionRow {
  readonly role: string;
  /** Runa principal e os dois itens da build a que a opção pertence. */
  readonly build: readonly number[];
  readonly kind: string;
  readonly ids: readonly number[];
  readonly games: number;
  readonly wins: number;
}

export interface RunePage {
  readonly primaryStyle: number;
  /** Runa principal primeiro. */
  readonly primary: readonly number[];
  readonly secondaryStyle: number;
  readonly secondary: readonly number[];
  /** Fragmentos de ataque, flex e defesa. */
  readonly shards: readonly number[];
}

/** Lê a página de runas no formato de 11 ids. Null se o formato não bater. */
export function runePageFrom(ids: readonly number[]): RunePage | null {
  if (ids.length !== 11) return null;
  return {
    primaryStyle: ids[0] ?? 0,
    primary: ids.slice(1, 5),
    secondaryStyle: ids[5] ?? 0,
    secondary: ids.slice(6, 8),
    shards: ids.slice(8, 11),
  };
}

/** Uma opção com escolha (fração dos jogos do campeão na posição) e taxa de vitória. */
export interface BuildChoice<T> {
  readonly value: T;
  readonly games: number;
  readonly wins: number;
  readonly pickRate: number;
  readonly winRate: number;
}

/**
 * Uma build: runa principal e dois itens completos que terminaram a partida juntos, com as runas,
 * feitiços, botas e outros itens usados com ela.
 */
export interface ChampionBuild {
  /** Identifica a build na URL, ex.: "8010-3078-6333". */
  readonly key: string;
  readonly keystone: number;
  /** Os dois itens da build, do menor id para o maior (sem ordem de compra). */
  readonly items: readonly number[];
  readonly games: number;
  readonly wins: number;
  /** Fração dos jogos do campeão na posição. */
  readonly pickRate: number;
  readonly winRate: number;
  /** Limite inferior de Wilson da taxa de vitória: ordena as builds mais fortes. */
  readonly wilsonLower: number;
  /** Opções usadas com a build, das mais jogadas para as menos; a escolha é sobre os jogos dela. */
  readonly runePages: readonly BuildChoice<RunePage>[];
  readonly spells: readonly BuildChoice<readonly number[]>[];
  readonly boots: readonly BuildChoice<number>[];
  /** Itens completos além dos dois da build. */
  readonly otherItems: readonly BuildChoice<number>[];
}

export function buildKey(ids: readonly number[]): string {
  return ids.join("-");
}

/**
 * Monta as builds de uma posição a partir das opções do banco, das mais jogadas para as menos.
 * `roleGames` são os jogos do campeão na posição, o denominador da escolha da build. Opções sem a
 * linha da build ficam de fora.
 */
export function championBuildsFrom(
  options: readonly BuildOptionRow[],
  roleGames: number,
): ChampionBuild[] {
  const groups = new Map<string, BuildOptionRow[]>();
  for (const option of options) {
    const key = buildKey(option.build);
    groups.set(key, [...(groups.get(key) ?? []), option]);
  }

  const builds: ChampionBuild[] = [];
  for (const [key, group] of groups) {
    const own = group.find((option) => option.kind === "build");
    const [keystone, ...items] = own?.ids ?? [];
    if (own === undefined || keystone === undefined || items.length !== 2) continue;

    const choices = <T>(kind: string, value: (ids: readonly number[]) => T | null) =>
      group
        .filter((option) => option.kind === kind)
        .toSorted((a, b) => b.games - a.games || b.wins - a.wins)
        .flatMap((option): BuildChoice<T>[] => {
          const parsed = value(option.ids);
          if (parsed === null) return [];
          return [
            {
              value: parsed,
              games: option.games,
              wins: option.wins,
              pickRate: option.games / own.games,
              winRate: option.games > 0 ? option.wins / option.games : 0,
            },
          ];
        });
    const single = (ids: readonly number[]) => ids[0] ?? null;

    builds.push({
      key,
      keystone,
      items,
      games: own.games,
      wins: own.wins,
      pickRate: roleGames > 0 ? own.games / roleGames : 0,
      winRate: own.games > 0 ? own.wins / own.games : 0,
      wilsonLower: wilsonLowerBound(own.wins, own.games),
      runePages: choices("rune_page", runePageFrom),
      spells: choices("spells", (ids) => (ids.length === 2 ? ids : null)),
      boots: choices("boots", single),
      otherItems: choices("item", single),
    });
  }
  return sortBuilds(builds, "jogada");
}

/** Ordem da lista de builds: pelo limite de Wilson (mais fortes) ou por jogos (mais jogadas). */
export type BuildSort = "forte" | "jogada";

export const DEFAULT_BUILD_SORT: BuildSort = "forte";

export const BUILD_SORTS: readonly { readonly value: BuildSort; readonly label: string }[] = [
  { value: "forte", label: "Mais fortes" },
  { value: "jogada", label: "Mais jogadas" },
];

/** Lê a ordem da URL; qualquer valor desconhecido vira a padrão. */
export function parseBuildSort(raw: string | undefined): BuildSort {
  return raw === "jogada" ? "jogada" : DEFAULT_BUILD_SORT;
}

/**
 * Mais fortes: pelo limite de Wilson, que pesa a taxa de vitória pela amostra. Builds com menos
 * de META_TONE_MIN_GAMES jogos vão para o fim, como na cor da taxa: com 3 de 3 vitórias, o limite
 * (44%) passaria à frente de uma build de 47% em 300 jogos. Mais jogadas: por jogos.
 */
export function sortBuilds(builds: readonly ChampionBuild[], sort: BuildSort): ChampionBuild[] {
  const small = (build: ChampionBuild) => (build.games < META_TONE_MIN_GAMES ? 1 : 0);
  return builds.toSorted((a, b) => {
    const order =
      sort === "forte"
        ? small(a) - small(b) || b.wilsonLower - a.wilsonLower || b.games - a.games
        : b.games - a.games || b.wins - a.wins;
    return order || a.key.localeCompare(b.key);
  });
}

/** Jogos mínimos de uma build para entrar entre as opções da página. */
/**
 * Ordem de habilidades de um campeão numa posição, das partidas que chegaram ao nível 13. Não
 * depende da build: vem das linhas `skill_order` e `skill_max`, que têm `build` vazio.
 */
export interface ChampionSkills {
  /** Partidas na amostra: a soma das ordens de máximo, que o banco guarda todas. */
  readonly games: number;
  /** Os primeiros 13 pontos, como slots (1 Q, 2 W, 3 E, 4 R); o caminho mais jogado primeiro. */
  readonly paths: readonly BuildChoice<readonly number[]>[];
  /** Q, W e E (slots 1 a 3) na ordem em que chegam ao máximo; a mais jogada primeiro. */
  readonly maxOrders: readonly BuildChoice<readonly number[]>[];
}

/** Nível mínimo das partidas na ordem de habilidades: o SKILL_ORDER_POINTS da agregação. */
export const SKILL_SAMPLE_LEVEL = 13;

/** Monta a ordem de habilidades de uma posição, ou null quando ela ainda não foi calculada. */
export function championSkillsFrom(options: readonly BuildOptionRow[]): ChampionSkills | null {
  const games = options
    .filter((option) => option.kind === "skill_max")
    .reduce((sum, option) => sum + option.games, 0);
  if (games === 0) return null;

  const choices = (kind: string) =>
    options
      .filter((option) => option.kind === kind)
      .toSorted((a, b) => b.games - a.games || b.wins - a.wins)
      .map((option): BuildChoice<readonly number[]> => ({
        value: option.ids,
        games: option.games,
        wins: option.wins,
        pickRate: option.games / games,
        winRate: option.games > 0 ? option.wins / option.games : 0,
      }));
  return { games, paths: choices("skill_order"), maxOrders: choices("skill_max") };
}

export const BUILD_MIN_GAMES = 50;

/** Quantas builds a página oferece. */
export const MAX_VISIBLE_BUILDS = 3;

export interface VisibleBuilds {
  readonly builds: readonly ChampionBuild[];
  /** Nenhuma build tem o mínimo de jogos: a lista traz só a mais jogada. */
  readonly smallSample: boolean;
}

/**
 * As builds que a página oferece: até MAX_VISIBLE_BUILDS com pelo menos BUILD_MIN_GAMES jogos, na
 * ordem pedida. Sem nenhuma com o mínimo, fica só a mais jogada, marcada como amostra pequena.
 */
export function visibleBuilds(builds: readonly ChampionBuild[], sort: BuildSort): VisibleBuilds {
  const eligible = builds.filter((build) => build.games >= BUILD_MIN_GAMES);
  if (eligible.length === 0) {
    const [mostPlayed] = sortBuilds(builds, "jogada");
    return { builds: mostPlayed === undefined ? [] : [mostPlayed], smallSample: true };
  }
  return { builds: sortBuilds(eligible, sort).slice(0, MAX_VISIBLE_BUILDS), smallSample: false };
}

/** A build pedida na URL, se existir, ou a primeira da lista. */
export function selectedBuild(
  builds: readonly ChampionBuild[],
  key: string | undefined,
): ChampionBuild | undefined {
  return builds.find((build) => build.key === key) ?? builds[0];
}

/** Fragmentos de cada fileira (ataque, flex e defesa), na ordem do cliente do jogo. */
export const SHARD_ROWS: readonly (readonly number[])[] = [
  [5008, 5005, 5007],
  [5008, 5010, 5001],
  [5011, 5013, 5001],
];

/** Opções de uma fileira de fragmentos; um fragmento escolhido fora da lista entra no fim. */
export function shardRowOptions(row: number, selected: number | undefined): readonly number[] {
  const options = SHARD_ROWS[row] ?? [];
  return selected === undefined || options.includes(selected) ? options : [...options, selected];
}

/** Fragmentos de runa (não estão no runesReforged.json do Data Dragon). */
export const SHARD_LABELS: Readonly<Record<number, string>> = {
  5001: "Vida por nível",
  5002: "Armadura",
  5003: "Resistência mágica",
  5005: "Velocidade de ataque",
  5007: "Aceleração de habilidade",
  5008: "Força adaptativa",
  5010: "Velocidade de movimento",
  5011: "Vida",
  5013: "Tenacidade e resistência a lentidão",
};
