import { TIERS } from "@lol/shared/tiers";
import { formatPercent } from "./meta-view";
import { POSITION_LABELS, formatCompact, formatDecimal, type EloParts } from "./labels";
import type { MasteryEntry, PlayerStats } from "./live-game";
import type { RankedSummary } from "./profile";
import type { Role } from "./roles";

/*
 * Marcas de cada jogador na partida ao vivo (duo, sequência, main, autofill...) e resumos do time.
 * Tudo aqui é cálculo puro sobre dados já carregados: nenhuma chamada à Riot.
 */

/** Bom, ruim ou neutro para o jogador e o time dele. A página pinta cada marca com essa cor. */
export type Tone = "good" | "bad" | "neutral";

export interface PlayerTag {
  readonly id: string;
  readonly label: string;
  readonly tone: Tone;
  /** O critério por trás da marca, em uma frase. Aparece ao passar o mouse. */
  readonly detail: string;
}

/**
 * Critérios das marcas, juntos para a decisão 024 documentar e os testes cobrirem. As partidas
 * recentes são até cinco ranqueadas da fila da partida.
 */
export const TAG_RULES = {
  /** Amostra mínima de partidas recentes para as marcas de estilo de jogo. */
  minGames: 3,
  /** Partidas no mesmo time para marcar duo. */
  duoGames: 2,
  /** Vitórias ou derrotas seguidas para marcar sequência. */
  streak: 3,
  /** Partidas recentes com o campeão para chamar de main sem olhar a maestria. */
  mainRecentGames: 3,
  /** Abaixo disso, pouca experiência no campeão. */
  lowMasteryPoints: 10_000,
  /** Fração das partidas recentes na mesma posição para ela contar como principal. */
  positionShare: 0.6,
  /** Fração das partidas com abate antes de a selva nascer. */
  invadeShare: 0.4,
  /** Média de abates solo, ou de abates e assistências no início, para marcar agressivo. */
  aggressiveSoloKills: 2,
  aggressiveEarlyTakedowns: 7,
  highCsPerMinute: 8,
  lowCsPerMinute: 5,
  goodVisionSupport: 2.5,
  goodVisionOther: 1.3,
  poorVisionSupport: 1.5,
  poorVisionOther: 0.5,
  highDeaths: 7,
  lowDeaths: 3,
  highKillParticipation: 0.65,
  newAccountLevel: 50,
} as const;

export interface Ally {
  readonly puuid: string;
  readonly name: string;
}

export interface TagInput {
  readonly championId: number;
  /** Posição estimada nesta partida. */
  readonly role: Role | null;
  /** Elo na fila da partida. */
  readonly ranked: RankedSummary | null;
  readonly stats: PlayerStats | null;
  /** Null quando a maestria não carregou. Lista vazia é conta sem maestria. */
  readonly masteries: readonly MasteryEntry[] | null;
  /** Aliados identificados na partida, sem o próprio jogador. */
  readonly allies: readonly Ally[];
  readonly bannedChampionIds: readonly number[];
  readonly championName: (championId: number) => string;
}

/** Sequência atual: resultado da partida mais recente e quantas seguidas iguais. */
export function streakOf(results: readonly boolean[]): { win: boolean; length: number } | null {
  const [first] = results;
  if (first === undefined) return null;
  let length = 0;
  for (const result of results) {
    if (result !== first) break;
    length += 1;
  }
  return { win: first, length };
}

/** Marcas do jogador, da mais importante para a menos: duo, sequência, campeão, posição, estilo. */
export function playerTags(input: TagInput): PlayerTag[] {
  const { stats, masteries } = input;
  const champion = input.championName(input.championId);
  const tags: PlayerTag[] = [];

  const party = partyTag(input);
  if (party !== null) tags.push(party);

  const streak = streakOf(stats?.results ?? []);
  if (streak !== null && streak.length >= TAG_RULES.streak) {
    tags.push(
      streak.win
        ? {
            id: "win-streak",
            label: `${streak.length} vitórias seguidas`,
            tone: "good",
            detail: "Sequência nas partidas ranqueadas recentes.",
          }
        : {
            id: "loss-streak",
            label: `${streak.length} derrotas seguidas`,
            tone: "bad",
            detail: "Sequência nas partidas ranqueadas recentes.",
          },
    );
  } else if (input.ranked?.hotStreak) {
    tags.push({
      id: "hot-streak",
      label: "Em sequência de vitórias",
      tone: "good",
      detail: "A Riot marca três ou mais vitórias seguidas na fila.",
    });
  }

  tags.push(...championTags(input, champion));

  if (stats !== null && stats.games >= TAG_RULES.minGames) {
    tags.push(...positionTags(stats, input.role), ...styleTags(stats));
  }

  if (stats?.summonerLevel != null && stats.summonerLevel < TAG_RULES.newAccountLevel) {
    tags.push({
      id: "new-account",
      label: "Conta nova",
      tone: "neutral",
      detail: `Nível ${stats.summonerLevel}.`,
    });
  }
  if (input.ranked?.veteran) {
    tags.push({
      id: "veteran",
      label: "Veterano no elo",
      tone: "neutral",
      detail: "Cem ou mais partidas neste elo.",
    });
  }
  if (input.ranked?.freshBlood) {
    tags.push({
      id: "fresh-blood",
      label: "Novo no elo",
      tone: "neutral",
      detail: "Subiu para este elo há pouco tempo.",
    });
  }

  // Sem maestria, a marca de main banido não tem base: ela usa o campeão com mais pontos.
  const top = masteries?.[0];
  if (
    top !== undefined &&
    top.championId !== input.championId &&
    input.bannedChampionIds.includes(top.championId)
  ) {
    tags.push({
      id: "main-banned",
      label: "Main banido",
      tone: "bad",
      detail: `${input.championName(top.championId)}, o campeão com mais maestria, foi banido.`,
    });
  }
  return tags;
}

const listFormat = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });

/**
 * Duo ou grupo: aliados desta partida que estiveram no mesmo time em partidas recentes. Um aliado
 * vira "Duo com Nome"; mais de um vira "Grupo de N", para um time pré-formado não encher o
 * cartão de marcas iguais.
 */
function partyTag({ stats, allies }: TagInput): PlayerTag | null {
  if (stats === null) return null;
  const partners = allies.flatMap((ally) => {
    const together = stats.teammates[ally.puuid] ?? 0;
    return together >= TAG_RULES.duoGames ? [{ ...ally, together }] : [];
  });

  const [partner] = partners;
  if (partner === undefined) return null;
  if (partners.length === 1) {
    return {
      id: "duo",
      label: `Duo com ${partner.name}`,
      tone: "neutral",
      detail: `No mesmo time em ${partner.together} das ${stats.games} partidas recentes.`,
    };
  }
  return {
    id: "party",
    label: `Grupo de ${partners.length + 1}`,
    tone: "neutral",
    detail: `Jogou no mesmo time de ${listFormat.format(partners.map((ally) => ally.name))} em partidas recentes.`,
  };
}

function championTags(input: TagInput, champion: string): PlayerTag[] {
  const { stats, masteries } = input;
  const top = masteries?.[0];
  const recentGames =
    stats?.champions.find((usage) => usage.championId === input.championId)?.games ?? 0;

  if (top?.championId === input.championId) {
    return [
      {
        id: "main",
        label: `Main ${champion}`,
        tone: "good",
        detail: `Campeão com mais maestria: ${formatCompact(top.points)} pontos.`,
      },
    ];
  }
  if (stats !== null && recentGames >= TAG_RULES.mainRecentGames) {
    return [
      {
        id: "main",
        label: `Main ${champion}`,
        tone: "good",
        detail: `${recentGames} das ${stats.games} partidas recentes com ${champion}.`,
      },
    ];
  }
  if (masteries === null) return [];

  const mastery = masteries.find((entry) => entry.championId === input.championId);
  if (mastery === undefined) {
    return [
      {
        id: "first-time",
        label: "Primeira vez",
        tone: "bad",
        detail: `Nenhum ponto de maestria com ${champion}.`,
      },
    ];
  }
  if (mastery.points < TAG_RULES.lowMasteryPoints) {
    return [
      {
        id: "low-mastery",
        label: "Pouca experiência",
        tone: "bad",
        detail: `${formatCompact(mastery.points)} pontos de maestria com ${champion}.`,
      },
    ];
  }
  return [];
}

function positionTags(stats: PlayerStats, role: Role | null): PlayerTag[] {
  if (role === null || stats.mainPosition === null) return [];
  if (stats.mainPositionGames / stats.games < TAG_RULES.positionShare) return [];

  const main = POSITION_LABELS[stats.mainPosition] ?? stats.mainPosition;
  const share = `${stats.mainPositionGames} das ${stats.games} partidas recentes`;
  if (stats.mainPosition === role) {
    return [
      {
        id: "main-role",
        label: "Na posição principal",
        tone: "good",
        detail: `${main} em ${share}.`,
      },
    ];
  }
  return [
    {
      id: "autofill",
      label: "Autofill provável",
      tone: "bad",
      detail: `Joga de ${main} em ${share}; nesta partida, a posição estimada é ${POSITION_LABELS[role]}.`,
    },
  ];
}

function styleTags(stats: PlayerStats): PlayerTag[] {
  const tags: PlayerTag[] = [];

  if (
    stats.invadeSample >= TAG_RULES.minGames &&
    stats.invadeGames / stats.invadeSample >= TAG_RULES.invadeShare
  ) {
    tags.push({
      id: "invader",
      label: "Invasor",
      tone: "neutral",
      detail: `Abate antes de a selva nascer em ${stats.invadeGames} de ${stats.invadeSample} partidas.`,
    });
  }

  const soloKills = stats.soloKills ?? 0;
  const early = stats.earlyTakedowns ?? 0;
  if (soloKills >= TAG_RULES.aggressiveSoloKills || early >= TAG_RULES.aggressiveEarlyTakedowns) {
    tags.push({
      id: "aggressive",
      label: "Agressivo no início",
      tone: "neutral",
      detail: `Média de ${formatDecimal(soloKills)} abates solo e ${formatDecimal(early)} abates ou assistências nos primeiros minutos.`,
    });
  }

  // Farm e visão comparam com a posição das partidas recentes, não com a desta partida.
  const support = stats.mainPosition === "UTILITY";
  if (stats.csPerMinute !== null) {
    const cs = `${formatDecimal(stats.csPerMinute)} de farm por minuto.`;
    if (stats.csPerMinute >= TAG_RULES.highCsPerMinute) {
      tags.push({ id: "high-cs", label: "Farm alto", tone: "good", detail: cs });
    } else if (!support && stats.csPerMinute < TAG_RULES.lowCsPerMinute) {
      tags.push({ id: "low-cs", label: "Farm baixo", tone: "bad", detail: cs });
    }
  }

  if (stats.visionPerMinute !== null) {
    const good = support ? TAG_RULES.goodVisionSupport : TAG_RULES.goodVisionOther;
    const poor = support ? TAG_RULES.poorVisionSupport : TAG_RULES.poorVisionOther;
    const vision = `${formatDecimal(stats.visionPerMinute)} de placar de visão por minuto.`;
    if (stats.visionPerMinute >= good) {
      tags.push({ id: "good-vision", label: "Boa visão", tone: "good", detail: vision });
    } else if (stats.visionPerMinute < poor) {
      tags.push({ id: "poor-vision", label: "Pouca visão", tone: "bad", detail: vision });
    }
  }

  if (stats.average !== null) {
    const deaths = `Média de ${formatDecimal(stats.average.deaths)} mortes por partida.`;
    if (stats.average.deaths >= TAG_RULES.highDeaths) {
      tags.push({ id: "high-deaths", label: "Morre muito", tone: "bad", detail: deaths });
    } else if (stats.average.deaths <= TAG_RULES.lowDeaths) {
      tags.push({ id: "low-deaths", label: "Morre pouco", tone: "good", detail: deaths });
    }
  }

  if ((stats.killParticipation ?? 0) >= TAG_RULES.highKillParticipation) {
    tags.push({
      id: "team-player",
      label: "Participativo",
      tone: "good",
      detail: `Participa de ${formatPercent(stats.killParticipation ?? 0)} dos abates do time.`,
    });
  }
  return tags;
}

/** Cor da taxa de vitória: verde a partir de 53%, vermelho abaixo de 47%, com 10 jogos ou mais. */
export function winRateTone(wins: number, games: number): Tone {
  if (games < 10) return "neutral";
  const rate = wins / games;
  if (rate >= 0.53) return "good";
  if (rate < 0.47) return "bad";
  return "neutral";
}

const DIVISION_STEPS = ["IV", "III", "II", "I"] as const;
const DIVISIONAL_TIERS = 7;

/** Elo em degraus: Ferro IV é 0, Diamante I é 27, Mestre 28, Grão-Mestre 29, Desafiante 30. */
export function rankScore(ranked: EloParts): number | null {
  const tierIndex = (TIERS as readonly string[]).indexOf(ranked.tier);
  if (tierIndex < 0) return null;
  if (tierIndex >= DIVISIONAL_TIERS) return DIVISIONAL_TIERS * 4 + (tierIndex - DIVISIONAL_TIERS);
  const division = DIVISION_STEPS.indexOf(ranked.division as (typeof DIVISION_STEPS)[number]);
  return tierIndex * 4 + Math.max(division, 0);
}

/** Elo médio dos jogadores com elo, arredondado para a divisão mais próxima. */
export function averageRank(
  ranks: readonly (EloParts | null)[],
): { elo: EloParts; players: number } | null {
  const scores = ranks.flatMap((ranked) => {
    const score = ranked === null ? null : rankScore(ranked);
    return score === null ? [] : [score];
  });
  if (scores.length === 0) return null;

  const average = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
  const apexStart = DIVISIONAL_TIERS * 4;
  const elo: EloParts =
    average >= apexStart
      ? {
          tier: TIERS[Math.min(DIVISIONAL_TIERS + average - apexStart, TIERS.length - 1)] ?? "",
          division: null,
        }
      : {
          tier: TIERS[Math.floor(average / 4)] ?? "",
          division: DIVISION_STEPS[average % 4] ?? null,
        };
  return { elo, players: scores.length };
}

/**
 * Perfil de dano estimado do time, pelas notas de ataque e magia do Data Dragon. É uma estimativa:
 * a build de cada jogador muda o dano real.
 */
export function damageProfile(
  champions: readonly ({ readonly attack: number; readonly magic: number } | undefined)[],
): { physical: number; magic: number } | null {
  let attack = 0;
  let magic = 0;
  for (const champion of champions) {
    if (champion === undefined) continue;
    attack += champion.attack;
    magic += champion.magic;
  }
  const total = attack + magic;
  if (total === 0) return null;
  return { physical: attack / total, magic: magic / total };
}
