/**
 * Funções puras da tela de meta: ordenação, agrupamento e formatação. Não importam o banco,
 * então podem ser testadas sem conexão.
 */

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

export interface RoleBuild {
  readonly runePages: readonly BuildChoice<RunePage>[];
  readonly keystones: readonly BuildChoice<number>[];
  readonly spells: readonly BuildChoice<readonly number[]>[];
  readonly core: readonly BuildChoice<readonly number[]>[];
  readonly boots: readonly BuildChoice<number>[];
  readonly items: readonly BuildChoice<number>[];
}

/**
 * Monta a build de uma posição a partir das opções do banco. `roleGames` são os jogos do campeão
 * na posição, o denominador da escolha. As opções vêm das mais jogadas para as menos.
 */
export function roleBuildFrom(options: readonly BuildOptionRow[], roleGames: number): RoleBuild {
  const choices = <T>(kind: string, value: (ids: readonly number[]) => T | null) =>
    options
      .filter((option) => option.kind === kind)
      .toSorted((a, b) => b.games - a.games || b.wins - a.wins)
      .flatMap((option) => {
        const parsed = value(option.ids);
        if (parsed === null) return [];
        return [
          {
            value: parsed,
            games: option.games,
            wins: option.wins,
            pickRate: roleGames > 0 ? option.games / roleGames : 0,
            winRate: option.games > 0 ? option.wins / option.games : 0,
          },
        ];
      });
  const single = (ids: readonly number[]) => ids[0] ?? null;

  return {
    runePages: choices("rune_page", runePageFrom),
    keystones: choices("keystone", single),
    spells: choices("spells", (ids) => ids),
    core: choices("core", (ids) => ids),
    boots: choices("boots", single),
    items: choices("item", single),
  };
}

/**
 * Página de runas em destaque: a mais usada entre as que levam a runa principal mais escolhida.
 * As páginas exatas se espalham em variações, então a mais usada no geral pode ser de outra runa
 * principal. Sem página com essa runa, fica a mais usada.
 */
export function featuredRunePage(build: RoleBuild): BuildChoice<RunePage> | undefined {
  const keystone = build.keystones[0]?.value;
  return build.runePages.find((page) => page.value.primary[0] === keystone) ?? build.runePages[0];
}

/** Uma build sem nenhuma opção: a agregação ainda não rodou para o patch. */
export function isEmptyBuild(build: RoleBuild): boolean {
  return Object.values(build).every((list: readonly unknown[]) => list.length === 0);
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
