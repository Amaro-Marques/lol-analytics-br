/**
 * Resumo e marcas do perfil, a partir das partidas ranqueadas recentes. Funções puras, como as da
 * partida ao vivo (live-insights.ts), e com as mesmas réguas sempre que a marca é a mesma.
 */
import { POSITION_LABELS, formatDecimal } from "./labels";
import { type PlayerTag, streakOf, TAG_RULES, winRateTone } from "./live-insights";
import { isRemake, type Profile, type RecentMatch } from "./profile";

/** Regras das marcas que só o perfil tem. */
export const PROFILE_RULES = {
  /** Partidas mínimas para marcas de estilo (KDA, posição, fase). */
  minGames: 5,
  /** Fração das partidas com o mesmo campeão para a marca de main. */
  mainChampionShare: 0.4,
  /** Partidas mínimas com o campeão para a marca de main. */
  mainChampionGames: 4,
  highKda: 3,
  lowKda: 1.5,
} as const;

export interface PositionCount {
  readonly position: string;
  readonly games: number;
}

export interface ProfileSummary {
  /** Partidas contadas: as recentes sem os remakes. */
  readonly games: number;
  readonly wins: number;
  /** Resultados da mais recente para a mais antiga, sem os remakes. */
  readonly results: readonly boolean[];
  /** Média de abates, mortes e assistências, ou null sem partidas com placar. */
  readonly average: {
    readonly kills: number;
    readonly deaths: number;
    readonly assists: number;
  } | null;
  /** Abates mais assistências por morte, na soma das partidas. Null sem placar. */
  readonly kda: number | null;
  /** Posições jogadas, da mais frequente para a menos. */
  readonly positions: readonly PositionCount[];
}

/** Resume as partidas recentes (mais recentes primeiro). Remakes ficam de fora, como no placar. */
export function profileSummary(recent: readonly RecentMatch[]): ProfileSummary {
  const counted = recent.filter((match) => !isRemake(match));
  const wins = counted.filter((match) => match.win).length;

  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let scored = 0;
  const positions = new Map<string, number>();
  for (const match of counted) {
    if (match.kills !== null && match.deaths !== null && match.assists !== null) {
      kills += match.kills;
      deaths += match.deaths;
      assists += match.assists;
      scored += 1;
    }
    if (match.position !== null) {
      positions.set(match.position, (positions.get(match.position) ?? 0) + 1);
    }
  }

  return {
    games: counted.length,
    wins,
    results: counted.map((match) => match.win),
    average:
      scored === 0
        ? null
        : { kills: kills / scored, deaths: deaths / scored, assists: assists / scored },
    kda: scored === 0 ? null : (kills + assists) / Math.max(deaths, 1),
    positions: [...positions]
      .map(([position, games]) => ({ position, games }))
      .sort((a, b) => b.games - a.games || a.position.localeCompare(b.position)),
  };
}

/**
 * Marcas do perfil: sequência, fase, main, posição, KDA e as marcas da Riot no elo solo/duo. As
 * cores seguem a partida ao vivo: verde é ponto forte, vermelho é ponto fraco, azul é informação.
 */
export function profileTags(
  profile: Pick<Profile, "ranked" | "level" | "topChampions">,
  summary: ProfileSummary,
  championName: (championId: number) => string,
): PlayerTag[] {
  const tags: PlayerTag[] = [];
  const { games } = summary;

  const streak = streakOf(summary.results);
  if (streak !== null && streak.length >= TAG_RULES.streak) {
    tags.push({
      id: streak.win ? "win-streak" : "loss-streak",
      label: `${streak.length} ${streak.win ? "vitórias" : "derrotas"} seguidas`,
      tone: streak.win ? "good" : "bad",
      detail: "Sequência nas partidas ranqueadas recentes.",
    });
  } else if (profile.ranked?.hotStreak) {
    tags.push({
      id: "hot-streak",
      label: "Em sequência de vitórias",
      tone: "good",
      detail: "A Riot marca três ou mais vitórias seguidas na fila.",
    });
  }

  const form = winRateTone(summary.wins, games);
  if (form !== "neutral") {
    tags.push({
      id: form === "good" ? "good-form" : "bad-form",
      label: form === "good" ? "Boa fase" : "Fase difícil",
      tone: form,
      detail: `${summary.wins}V ${games - summary.wins}D nas últimas ${games} ranqueadas.`,
    });
  }

  const [main] = profile.topChampions;
  if (
    main !== undefined &&
    games > 0 &&
    main.games >= PROFILE_RULES.mainChampionGames &&
    main.games / games >= PROFILE_RULES.mainChampionShare
  ) {
    tags.push({
      id: "main-champion",
      label: `Main ${championName(main.championId)}`,
      tone: "neutral",
      detail: `${main.games} das últimas ${games} ranqueadas.`,
    });
  }

  if (games >= PROFILE_RULES.minGames) {
    const [top] = summary.positions;
    if (top !== undefined && top.games / games >= TAG_RULES.positionShare) {
      const label = POSITION_LABELS[top.position] ?? top.position;
      tags.push({
        id: "main-position",
        label: `Joga de ${label}`,
        tone: "neutral",
        detail: `${top.games} das últimas ${games} ranqueadas.`,
      });
    } else if (summary.positions.length >= 3) {
      tags.push({
        id: "flex-positions",
        label: "Várias posições",
        tone: "neutral",
        detail: "Nenhuma posição passa de 60% das partidas recentes.",
      });
    }

    if (summary.kda !== null && summary.kda >= PROFILE_RULES.highKda) {
      tags.push({
        id: "high-kda",
        label: `KDA alto (${formatDecimal(summary.kda)})`,
        tone: "good",
        detail: "Abates mais assistências por morte nas partidas recentes.",
      });
    } else if (summary.kda !== null && summary.kda < PROFILE_RULES.lowKda) {
      tags.push({
        id: "low-kda",
        label: `KDA baixo (${formatDecimal(summary.kda)})`,
        tone: "bad",
        detail: "Abates mais assistências por morte nas partidas recentes.",
      });
    }
  }

  if (profile.level < TAG_RULES.newAccountLevel) {
    tags.push({
      id: "new-account",
      label: "Conta nova",
      tone: "neutral",
      detail: `Nível ${profile.level}.`,
    });
  }
  if (profile.ranked?.veteran) {
    tags.push({
      id: "veteran",
      label: "Veterano no elo",
      tone: "neutral",
      detail: "Cem ou mais partidas neste elo.",
    });
  }
  if (profile.ranked?.freshBlood) {
    tags.push({
      id: "fresh-blood",
      label: "Novo no elo",
      tone: "neutral",
      detail: "Subiu para este elo há pouco tempo.",
    });
  }

  return tags;
}
