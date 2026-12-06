import { ROLE_ORDER, type StatRow } from "./meta-view";

/*
 * Posição provável de cada jogador na partida ao vivo. O SPECTATOR-V5 não informa a posição, então
 * ela é estimada, como os sites de partida ao vivo fazem:
 * - A base é a distribuição de posições do campeão no patch (tabela champion_role_stats).
 * - Golpear (feitiço 11) praticamente define o caçador da selva.
 * - Curar, Exaustão e Teleporte puxam para atirador, suporte e topo, com peso menor.
 * - A melhor combinação dos cinco jogadores com as cinco posições vence. São 120 combinações por
 *   time, então a busca é exaustiva.
 */

export type Role = (typeof ROLE_ORDER)[number];

export const SMITE_SPELL_ID = 11;
const HEAL_SPELL_ID = 7;
const EXHAUST_SPELL_ID = 3;
const TELEPORT_SPELL_ID = 12;

/** Probabilidade mínima de uma posição, para um campeão nunca visto nela não zerar a combinação. */
const FLOOR = 0.01;

/** Distribuição de posições por campeão: fração dos jogos do campeão em cada posição. */
export type RoleDistribution = ReadonlyMap<number, Readonly<Partial<Record<Role, number>>>>;

export interface RoleInput {
  readonly championId: number;
  readonly spellIds: readonly number[];
}

/** Agrupa as linhas do meta em fração de jogos por posição, para cada campeão. */
export function roleDistributionFrom(rows: readonly StatRow[]): RoleDistribution {
  const totals = new Map<number, number>();
  for (const row of rows) totals.set(row.championId, (totals.get(row.championId) ?? 0) + row.games);

  const distribution = new Map<number, Partial<Record<Role, number>>>();
  for (const row of rows) {
    const total = totals.get(row.championId) ?? 0;
    if (total === 0 || !isRole(row.role)) continue;
    const entry = distribution.get(row.championId) ?? {};
    entry[row.role] = row.games / total;
    distribution.set(row.championId, entry);
  }
  return distribution;
}

function isRole(value: string): value is Role {
  return (ROLE_ORDER as readonly string[]).includes(value);
}

/** Pontuação de um jogador em uma posição: campeão vezes o peso dos feitiços. */
function scoreFor(player: RoleInput, role: Role, distribution: RoleDistribution): number {
  const champion = distribution.get(player.championId);
  // Campeão sem dado no patch: todas as posições valem o mesmo e só os feitiços decidem.
  let score = champion === undefined ? 1 / ROLE_ORDER.length : (champion[role] ?? 0);
  score = Math.max(score, FLOOR);

  const spells = new Set(player.spellIds);
  const hasSmite = spells.has(SMITE_SPELL_ID);
  if (role === "JUNGLE") score *= hasSmite ? 50 : 0.02;
  else if (hasSmite) score *= 0.02;
  if (spells.has(HEAL_SPELL_ID) && role === "BOTTOM") score *= 3;
  if (spells.has(EXHAUST_SPELL_ID) && role === "UTILITY") score *= 2.5;
  if (spells.has(TELEPORT_SPELL_ID) && role === "TOP") score *= 2;
  return score;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [
      item,
      ...rest,
    ]),
  );
}

const ROLE_PERMUTATIONS = permutations(ROLE_ORDER);

/**
 * Posição de cada jogador de um time, na ordem recebida. Só funciona com cinco jogadores (Summoner's
 * Rift). Para outro tamanho de time, devolve null para todos.
 */
export function inferTeamRoles(
  players: readonly RoleInput[],
  distribution: RoleDistribution,
): (Role | null)[] {
  if (players.length !== ROLE_ORDER.length) return players.map(() => null);

  const scores = players.map((player) =>
    ROLE_ORDER.map((role) => Math.log(scoreFor(player, role, distribution))),
  );

  let best: readonly Role[] = ROLE_ORDER;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const assignment of ROLE_PERMUTATIONS) {
    let total = 0;
    assignment.forEach((role, playerIndex) => {
      total += scores[playerIndex]?.[ROLE_ORDER.indexOf(role)] ?? Number.NEGATIVE_INFINITY;
    });
    if (total > bestScore) {
      bestScore = total;
      best = assignment;
    }
  }
  return [...best];
}
