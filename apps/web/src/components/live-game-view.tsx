import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { RegionId } from "@lol/shared/regions";
import {
  loadLatestChampionIndex,
  loadLatestRuneIndex,
  loadLatestSpellIndex,
  type ChampionInfo,
  type IconInfo,
} from "@/lib/ddragon";
import { POSITION_LABELS, eloLabel, formatCompact, formatDecimal } from "@/lib/labels";
import {
  findLiveGame,
  isLiveStatsEnabled,
  loadMasteries,
  loadPlayerRanks,
  loadRecentStats,
  loadRiotId,
  loadRoleDistribution,
  rankKindFor,
  statsQueueFor,
  teamsOf,
  type LiveGame,
  type LiveParticipant,
  type LiveSlot,
  type LiveTeam,
  type MasteryEntry,
  type PlayerStats,
  type RankKind,
} from "@/lib/live-game";
import {
  averageRank,
  damageProfile,
  playerTags,
  type Ally,
  type PlayerTag,
  type Tone,
} from "@/lib/live-insights";
import { formatPercent } from "@/lib/meta-view";
import type { RankedSummary, RiotIdParts } from "@/lib/profile";
import { GameClock } from "./game-clock";
import { TEAM_STYLE, TIER_FILL, TIER_TEXT, TONE_CHIP } from "./status-style";
import { focusRing, linkClass, panelClass, sectionTitleClass } from "./ui";
import { WinRateBar } from "./win-rate-bar";

// A hora de início não muda, então formatar não depende do relógio da renderização.
const startFormat = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

const QUEUE_LABELS: Record<number, string> = {
  400: "Normal com escolha",
  420: "Ranqueada solo/duo",
  430: "Normal às cegas",
  440: "Ranqueada flex",
  450: "ARAM",
  480: "Partida rápida",
  490: "Partida rápida",
  1700: "Arena",
};

const MODE_LABELS: Record<string, string> = {
  CLASSIC: "Modo clássico",
  ARAM: "ARAM",
  URF: "URF",
  CHERRY: "Arena",
};

const TONE_WORD: Record<Tone, string> = {
  good: "Ponto forte",
  bad: "Ponto fraco",
  neutral: "Informação",
};

const DEFAULT_TEAM = { label: "Time", bar: "bg-mist", text: "text-parchment" };

interface StaticData {
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  readonly spells: ReadonlyMap<number, IconInfo>;
  readonly runes: ReadonlyMap<number, IconInfo>;
}

/** O que todo cartão de jogador precisa saber da partida. */
interface CardContext {
  readonly region: RegionId;
  readonly data: StaticData;
  /** Elo exibido. Null quando a partida não mostra elo (fila sem ranqueada e estatísticas desligadas). */
  readonly rankKind: RankKind | null;
  /** Fila das estatísticas recentes. Null com LIVE_GAME_STATS_ENABLED desligada. */
  readonly statsQueueId: number | null;
  readonly searchedPuuid: string;
  readonly bannedChampionIds: readonly number[];
}

interface LiveGameViewProps {
  readonly region: RegionId;
  readonly puuid: string;
  readonly profileHref: string;
}

/**
 * Partida ao vivo: resumo da partida e os dois times lado a lado, azul à esquerda e vermelho à
 * direita, com os jogadores do topo ao suporte. Cada cartão carrega elo e, com a flag ligada,
 * estatísticas e marcas dentro de um Suspense próprio, então os times aparecem aos poucos.
 */
export async function LiveGameView({ region, puuid, profileHref }: LiveGameViewProps) {
  let game: LiveGame | null;
  try {
    game = await findLiveGame(region, puuid);
  } catch (error) {
    console.error("Falha ao buscar a partida ao vivo", { region, error });
    return <LiveGameUnavailable />;
  }
  if (game === null) return <NotInGame profileHref={profileHref} />;

  const [champions, spells, runes, distribution] = await Promise.all([
    loadLatestChampionIndex(),
    loadLatestSpellIndex(),
    loadLatestRuneIndex(),
    loadRoleDistribution(region),
  ]);
  const teams = teamsOf(game, distribution);
  const statsEnabled = isLiveStatsEnabled();
  const gameRank = rankKindFor(game.queueId);
  const context: CardContext = {
    region,
    data: { champions, spells, runes },
    // Fora das ranqueadas, o cliente não mostra elo. Com as estatísticas ligadas, mostra a solo/duo.
    rankKind: gameRank ?? (statsEnabled ? "solo" : null),
    statsQueueId: statsEnabled ? statsQueueFor(game.queueId) : null,
    searchedPuuid: puuid,
    bannedChampionIds: game.bans.map((ban) => ban.championId),
  };
  // Dois times de cinco ficam em grade única: o topo azul fica na mesma linha do topo vermelho.
  const aligned = teams.length === 2 && teams.every((team) => team.slots.length === 5);

  return (
    <>
      <GameSummary game={game} showsSoloRank={gameRank === null && context.rankKind !== null} />

      <div
        className={`grid gap-4 ${teams.length > 1 ? "lg:grid-cols-2" : ""} ${
          aligned ? "lg:grid-rows-[auto_repeat(5,auto)]" : ""
        }`}
      >
        {teams.map((team) => (
          <TeamPanel key={team.teamId} team={team} context={context} aligned={aligned} />
        ))}
      </div>

      <Legend statsEnabled={statsEnabled} />
    </>
  );
}

/** Esqueleto enquanto a partida carrega: os dois painéis vazios, no lugar dos times. */
export function LiveGameLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <p className="text-mist">Buscando a partida…</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {[100, 200].map((teamId) => (
          <div key={teamId} className={`${panelClass} flex flex-col gap-2 p-3`}>
            {[0, 1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="h-[4.5rem] rounded-lg bg-raised/60 motion-safe:animate-pulse"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function championLabel(championId: number, champions: ReadonlyMap<number, ChampionInfo>): string {
  return champions.get(championId)?.name ?? `Campeão ${championId}`;
}

function GameSummary({
  game,
  showsSoloRank,
}: {
  readonly game: LiveGame;
  readonly showsSoloRank: boolean;
}) {
  const queueLabel =
    (game.queueId !== null ? QUEUE_LABELS[game.queueId] : undefined) ??
    MODE_LABELS[game.gameMode] ??
    game.gameMode;

  return (
    <div className={`${panelClass} flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3`}>
      <span className="flex items-center gap-2 font-semibold text-parchment">
        <span aria-hidden="true" className="size-2 animate-live rounded-full bg-bad" />
        Ao vivo
        <span className="font-display text-lg text-gold-soft">
          <GameClock startMs={game.gameStartTimeMs} />
        </span>
      </span>
      <span className="text-parchment">{queueLabel}</span>
      {game.gameStartTimeMs > 0 ? (
        <span className="text-mist">
          Começou às {startFormat.format(new Date(game.gameStartTimeMs))}
        </span>
      ) : null}
      {showsSoloRank ? <span className="text-mist">Elo exibido: ranqueada solo/duo</span> : null}
    </div>
  );
}

/** Aliados identificados do time, para a marca de duo. Sem Riot ID, o nome é o do campeão. */
function alliesOf(team: LiveTeam, champions: ReadonlyMap<number, ChampionInfo>): Ally[] {
  return team.slots.flatMap(({ participant }) =>
    participant.puuid === null || participant.bot
      ? []
      : [
          {
            puuid: participant.puuid,
            name: participant.riotId?.gameName ?? championLabel(participant.championId, champions),
          },
        ],
  );
}

function TeamPanel({
  team,
  context,
  aligned,
}: {
  readonly team: LiveTeam;
  readonly context: CardContext;
  readonly aligned: boolean;
}) {
  const style = TEAM_STYLE[team.teamId] ?? { ...DEFAULT_TEAM, label: `Time ${team.teamId}` };
  const headingId = `time-${team.teamId}`;
  const allies = alliesOf(team, context.data.champions);
  const damage = damageProfile(
    team.slots.map((slot) => context.data.champions.get(slot.participant.championId)),
  );

  return (
    <section
      aria-labelledby={headingId}
      className={`${panelClass} flex flex-col gap-2 p-3 ${
        aligned ? "lg:row-span-6 lg:grid lg:grid-rows-subgrid" : ""
      }`}
    >
      <header className="flex flex-col gap-2.5 px-1 pt-1 pb-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span aria-hidden="true" className={`h-4 w-1 self-center rounded-full ${style.bar}`} />
            <h2 id={headingId} className={sectionTitleClass}>
              {style.label}
            </h2>
            <Suspense fallback={null}>
              <TeamRank team={team} context={context} />
            </Suspense>
          </div>
          <Bans championIds={team.bans} champions={context.data.champions} />
        </div>
        {damage ? <DamageBar physical={damage.physical} magic={damage.magic} /> : null}
      </header>

      {team.slots.map((slot, index) => (
        <Suspense
          key={slot.participant.puuid ?? `${team.teamId}-${index}`}
          fallback={<PlayerCardShell slot={slot} context={context} placeholder="Carregando…" />}
        >
          <PlayerCard
            slot={slot}
            context={context}
            allies={allies.filter((ally) => ally.puuid !== slot.participant.puuid)}
          />
        </Suspense>
      ))}
    </section>
  );
}

/** Elo médio do time. Usa as mesmas consultas dos cartões, que o cache junta em uma só. */
async function TeamRank({
  team,
  context,
}: {
  readonly team: LiveTeam;
  readonly context: CardContext;
}) {
  const kind = context.rankKind;
  if (kind === null) return null;

  const puuids = team.slots.flatMap(({ participant }) =>
    participant.puuid === null || participant.bot ? [] : [participant.puuid],
  );
  const settled = await Promise.allSettled(
    puuids.map((puuid) => loadPlayerRanks(context.region, puuid)),
  );
  const average = averageRank(
    settled.map((result) => (result.status === "fulfilled" ? result.value[kind] : null)),
  );
  if (average === null) return null;

  return (
    <span className="text-sm text-mist">
      Elo médio{" "}
      <span className={`font-semibold ${TIER_TEXT[average.elo.tier] ?? "text-parchment"}`}>
        {eloLabel(average.elo)}
      </span>
    </span>
  );
}

function Bans({
  championIds,
  champions,
}: {
  readonly championIds: readonly number[];
  readonly champions: ReadonlyMap<number, ChampionInfo>;
}) {
  if (championIds.length === 0) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-mist">Banidos</span>
      <ul className="flex gap-1">
        {championIds.map((championId) => {
          const champion = champions.get(championId);
          const name = championLabel(championId, champions);
          return (
            <li key={championId} title={name}>
              {champion ? (
                <Image
                  src={champion.icon}
                  alt={name}
                  width={22}
                  height={22}
                  className="rounded-md opacity-55 grayscale"
                />
              ) : (
                <span className="text-xs text-mist">{name}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DamageBar({ physical, magic }: { readonly physical: number; readonly magic: number }) {
  return (
    <div
      className="flex items-center gap-2 text-xs"
      title="Estimativa pelas notas de ataque e magia de cada campeão no Data Dragon. A build muda o dano real."
    >
      <span className="text-physical tabular-nums">{formatPercent(physical)} físico</span>
      <span aria-hidden="true" className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-line">
        <span className="bg-physical" style={{ width: `${physical * 100}%` }} />
        <span className="flex-1 bg-magic" />
      </span>
      <span className="text-magic tabular-nums">{formatPercent(magic)} mágico</span>
    </div>
  );
}

/**
 * Cartão de um participante. Bot e jogador que esconde a partida não são identificados: o cartão
 * mostra campeão, feitiços e runas, e nada que identifique a conta.
 */
async function PlayerCard({
  slot,
  context,
  allies,
}: {
  readonly slot: LiveSlot;
  readonly context: CardContext;
  readonly allies: readonly Ally[];
}) {
  const { participant } = slot;
  if (participant.bot) return <PlayerCardShell slot={slot} context={context} placeholder="Bot" />;
  if (participant.puuid === null) {
    return <PlayerCardShell slot={slot} context={context} placeholder="Jogador oculto" />;
  }
  const puuid = participant.puuid;

  const [riotIdResult, ranksResult] = await Promise.allSettled([
    participant.riotId ?? loadRiotId(context.region, puuid),
    loadPlayerRanks(context.region, puuid),
  ]);
  if (riotIdResult.status === "rejected" || ranksResult.status === "rejected") {
    console.error("Falha ao carregar um jogador da partida", {
      region: context.region,
      riotId: riotIdResult.status === "rejected" ? riotIdResult.reason : null,
      ranks: ranksResult.status === "rejected" ? ranksResult.reason : null,
    });
  }
  const riotId = riotIdResult.status === "fulfilled" ? riotIdResult.value : null;
  const ranked =
    ranksResult.status === "fulfilled" && context.rankKind !== null
      ? ranksResult.value[context.rankKind]
      : null;
  const rankUnavailable = ranksResult.status === "rejected";

  return (
    <PlayerCardShell
      slot={slot}
      context={context}
      riotId={riotId}
      placeholder={riotId === null ? "Riot ID indisponível" : undefined}
      rank={
        context.rankKind === null ? null : (
          <RankBlock ranked={ranked} unavailable={rankUnavailable} />
        )
      }
      insights={
        context.statsQueueId === null ? null : (
          // Estatísticas são a parte mais cara: nome e elo já aparecem sem elas.
          <Suspense fallback={<p className="mt-2.5 text-xs text-mist">Carregando estatísticas…</p>}>
            <PlayerInsights
              puuid={puuid}
              slot={slot}
              context={context}
              queueId={context.statsQueueId}
              ranked={ranked}
              allies={allies}
            />
          </Suspense>
        )
      }
    />
  );
}

function PlayerCardShell({
  slot,
  context,
  riotId = null,
  placeholder,
  rank = null,
  insights = null,
}: {
  readonly slot: LiveSlot;
  readonly context: CardContext;
  readonly riotId?: RiotIdParts | null;
  /** Texto no lugar do Riot ID: carregando, bot, oculto ou indisponível. */
  readonly placeholder?: string;
  readonly rank?: ReactNode;
  readonly insights?: ReactNode;
}) {
  const { participant, role } = slot;
  const searched = participant.puuid !== null && participant.puuid === context.searchedPuuid;
  const championName = championLabel(participant.championId, context.data.champions);
  const name = riotId ? `${riotId.gameName}#${riotId.tagLine}` : (placeholder ?? "");

  return (
    <article
      aria-label={`${name}, ${championName}`}
      className={`rounded-lg border p-3 ${
        searched ? "border-gold/60 bg-raised" : "border-line/70 bg-raised/45"
      }`}
    >
      <div className="flex items-start gap-3">
        <ChampionStack participant={participant} data={context.data} />

        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <div className="min-w-0">
            {riotId ? (
              <Link
                href={`/invocador/${context.region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}`}
                className={`block truncate rounded-sm font-semibold text-parchment hover:text-gold-soft ${focusRing}`}
                translate="no"
              >
                {riotId.gameName}
                <span className="font-normal text-mist">#{riotId.tagLine}</span>
              </Link>
            ) : (
              <span className="block truncate text-mist">{placeholder}</span>
            )}
            {searched ? <span className="sr-only">Jogador buscado.</span> : null}
            <p className="mt-0.5 flex items-center gap-2 text-sm text-mist">
              <span className="truncate">{championName}</span>
              {role ? (
                <span className="shrink-0 rounded bg-ink/70 px-1.5 py-px text-xs text-parchment">
                  {POSITION_LABELS[role]}
                </span>
              ) : null}
            </p>
          </div>
          {rank}
        </div>
      </div>
      {insights}
    </article>
  );
}

/** Campeão, feitiços e runas, como na tela de carregamento do jogo. */
function ChampionStack({
  participant,
  data,
}: {
  readonly participant: LiveParticipant;
  readonly data: StaticData;
}) {
  const champion = data.champions.get(participant.championId);
  const [spellA, spellB] = participant.spellIds;

  return (
    <div className="flex shrink-0 gap-1">
      {champion ? (
        <Image
          src={champion.icon}
          alt=""
          width={48}
          height={48}
          className="size-12 rounded-lg border border-line"
        />
      ) : (
        <span aria-hidden="true" className="block size-12 rounded-lg bg-line" />
      )}
      <div className="grid grid-rows-2 gap-1">
        <SmallIcon
          info={spellA === undefined ? undefined : data.spells.get(spellA)}
          shape="square"
        />
        <SmallIcon
          info={spellB === undefined ? undefined : data.spells.get(spellB)}
          shape="square"
        />
      </div>
      <div className="grid grid-rows-2 gap-1">
        <SmallIcon
          info={
            participant.keystoneId === null ? undefined : data.runes.get(participant.keystoneId)
          }
          shape="round"
        />
        <SmallIcon
          info={
            participant.subStyleId === null ? undefined : data.runes.get(participant.subStyleId)
          }
          shape="round"
          inset
        />
      </div>
    </div>
  );
}

function SmallIcon({
  info,
  shape,
  inset = false,
}: {
  readonly info: IconInfo | undefined;
  readonly shape: "square" | "round";
  /** Árvore secundária: ícone menor dentro do círculo. */
  readonly inset?: boolean;
}) {
  const box = `block size-[22px] ${shape === "round" ? "rounded-full bg-ink" : "rounded-md bg-line"}`;
  if (info === undefined) return <span aria-hidden="true" className={box} />;
  return (
    <span className={`${box} grid place-items-center overflow-hidden`} title={info.name}>
      <Image
        src={info.icon}
        alt={info.name}
        width={22}
        height={22}
        className={inset ? "size-3.5" : "size-[22px]"}
      />
    </span>
  );
}

function RankBlock({
  ranked,
  unavailable,
}: {
  readonly ranked: RankedSummary | null;
  readonly unavailable: boolean;
}) {
  if (unavailable) return <span className="text-sm text-mist">Elo indisponível</span>;
  if (ranked === null) return <span className="text-sm text-mist">Sem elo</span>;

  return (
    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
      <span className="flex items-center gap-1.5 text-sm whitespace-nowrap">
        <span
          aria-hidden="true"
          className={`size-2 rounded-full ${TIER_FILL[ranked.tier] ?? "bg-mist"}`}
        />
        <span className={`font-semibold ${TIER_TEXT[ranked.tier] ?? "text-parchment"}`}>
          {eloLabel(ranked)}
        </span>
        <span className="text-mist tabular-nums">{ranked.leaguePoints} PDL</span>
      </span>
      <WinRateBar wins={ranked.wins} losses={ranked.losses} />
    </div>
  );
}

/** Marcas, partidas recentes e maestria. Só com LIVE_GAME_STATS_ENABLED ligada. */
async function PlayerInsights({
  puuid,
  slot,
  context,
  queueId,
  ranked,
  allies,
}: {
  readonly puuid: string;
  readonly slot: LiveSlot;
  readonly context: CardContext;
  readonly queueId: number;
  readonly ranked: RankedSummary | null;
  readonly allies: readonly Ally[];
}) {
  const [statsResult, masteriesResult] = await Promise.allSettled([
    loadRecentStats(context.region, puuid, queueId),
    loadMasteries(context.region, puuid),
  ]);
  if (statsResult.status === "rejected" || masteriesResult.status === "rejected") {
    console.error("Falha ao carregar estatísticas de um jogador", {
      region: context.region,
      stats: statsResult.status === "rejected" ? statsResult.reason : null,
      masteries: masteriesResult.status === "rejected" ? masteriesResult.reason : null,
    });
  }
  const stats = statsResult.status === "fulfilled" ? statsResult.value : null;
  const masteries = masteriesResult.status === "fulfilled" ? masteriesResult.value : null;
  if (stats === null && masteries === null) {
    return <p className="mt-2.5 text-xs text-mist">Estatísticas indisponíveis agora.</p>;
  }

  const { champions } = context.data;
  const championId = slot.participant.championId;
  const tags = playerTags({
    championId,
    role: slot.role,
    ranked,
    stats,
    masteries,
    allies,
    bannedChampionIds: context.bannedChampionIds,
    championName: (id) => championLabel(id, champions),
  });
  const mastery = masteries?.find((entry) => entry.championId === championId) ?? null;

  return (
    <>
      {tags.length > 0 ? <TagList tags={tags} /> : null}
      <RecentLine stats={stats} mastery={mastery} />
    </>
  );
}

function TagList({ tags }: { readonly tags: readonly PlayerTag[] }) {
  return (
    <ul aria-label="Marcas do jogador" className="mt-2.5 flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <li
          key={tag.id}
          title={tag.detail}
          className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${TONE_CHIP[tag.tone]}`}
        >
          <ToneGlyph tone={tag.tone} />
          <span className="sr-only">{TONE_WORD[tag.tone]}: </span>
          {tag.label}
          <span className="sr-only">. {tag.detail}</span>
        </li>
      ))}
    </ul>
  );
}

/** Seta para cima, para baixo ou ponto: a cor não é o único sinal do status. */
function ToneGlyph({ tone }: { readonly tone: Tone }) {
  if (tone === "neutral") {
    return <span aria-hidden="true" className="size-1 rounded-full bg-current" />;
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 8 8" className="size-2 fill-current">
      {tone === "good" ? <path d="M4 1 7.5 6.5h-7z" /> : <path d="M4 7 .5 1.5h7z" />}
    </svg>
  );
}

function RecentLine({
  stats,
  mastery,
}: {
  readonly stats: PlayerStats | null;
  readonly mastery: MasteryEntry | null;
}) {
  const items: ReactNode[] = [];
  if (stats !== null && stats.games > 0) {
    items.push(<ResultsStrip key="results" results={stats.results} />);
    if (stats.average) {
      items.push(
        <span key="kda">
          KDA {formatDecimal(stats.average.kills)}/{formatDecimal(stats.average.deaths)}/
          {formatDecimal(stats.average.assists)}
        </span>,
      );
    }
    if (stats.csPerMinute !== null) {
      items.push(<span key="cs">{formatDecimal(stats.csPerMinute)} farm/min</span>);
    }
  } else if (stats !== null) {
    items.push(<span key="none">Sem ranqueadas recentes nesta fila</span>);
  }
  if (mastery !== null) {
    items.push(
      <span key="mastery">
        Maestria {mastery.level} ({formatCompact(mastery.points)} pts)
      </span>,
    );
  }
  if (items.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist tabular-nums">
      {items}
    </div>
  );
}

/** Vitórias e derrotas recentes, da mais nova (à esquerda) para a mais antiga. */
function ResultsStrip({ results }: { readonly results: readonly boolean[] }) {
  const wins = results.filter(Boolean).length;
  return (
    <span className="flex items-center gap-1.5">
      <span className="sr-only">
        Últimas {results.length} ranqueadas, da mais recente:{" "}
        {results.map((win) => (win ? "vitória" : "derrota")).join(", ")}.
      </span>
      <span aria-hidden="true" className="flex gap-0.5">
        {results.map((win, index) => (
          <span
            // A ordem é fixa (da mais recente), então o índice identifica a partida.
            key={index}
            className={`h-3.5 w-1.5 rounded-sm ${win ? "bg-good" : "bg-bad"}`}
          />
        ))}
      </span>
      <span aria-hidden="true">
        {wins}V {results.length - wins}D
      </span>
    </span>
  );
}

function Legend({ statsEnabled }: { readonly statsEnabled: boolean }) {
  return (
    <section aria-labelledby="como-ler" className="text-sm text-mist">
      <h2 id="como-ler" className="sr-only">
        Como ler a partida
      </h2>
      <ul className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {statsEnabled ? (
          <>
            <li className="flex items-center gap-2">
              <span className={`rounded-md border px-2 py-0.5 text-xs ${TONE_CHIP.good}`}>
                Verde
              </span>
              ponto forte do jogador
            </li>
            <li className="flex items-center gap-2">
              <span className={`rounded-md border px-2 py-0.5 text-xs ${TONE_CHIP.bad}`}>
                Vermelho
              </span>
              ponto fraco
            </li>
            <li className="flex items-center gap-2">
              <span className={`rounded-md border px-2 py-0.5 text-xs ${TONE_CHIP.neutral}`}>
                Azul
              </span>
              informação neutra
            </li>
          </>
        ) : null}
        <li>
          Posições
          {statsEnabled ? ", autofill" : ""} e perfil de dano são estimativas pelo campeão e pelos
          feitiços.
        </li>
      </ul>
    </section>
  );
}

function NotInGame({ profileHref }: { readonly profileHref: string }) {
  return (
    <section aria-labelledby="fora-de-partida" className={`${panelClass} p-6`}>
      <h2 id="fora-de-partida" className={sectionTitleClass}>
        Fora de partida
      </h2>
      <p className="mt-3 text-mist">Este jogador não está em uma partida agora.</p>
      <p className="mt-1 text-sm text-mist">
        A consulta fica guardada por 30 segundos. Atualize a página depois que a partida começar.
      </p>
      <Link href={profileHref} className={`mt-5 inline-block ${linkClass}`}>
        Ver perfil
      </Link>
    </section>
  );
}

function LiveGameUnavailable() {
  return (
    <section aria-labelledby="partida-indisponivel" className={`${panelClass} p-6`}>
      <h2 id="partida-indisponivel" className={sectionTitleClass}>
        Partida indisponível
      </h2>
      <p className="mt-3 text-mist">A Riot não respondeu agora. Tente de novo em alguns minutos.</p>
    </section>
  );
}
