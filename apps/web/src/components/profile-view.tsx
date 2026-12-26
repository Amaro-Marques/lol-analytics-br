import Image from "next/image";
import Link from "next/link";
import { REGIONS } from "@lol/shared/regions";
import type { ChampionInfo } from "@/lib/ddragon";
import { POSITION_LABELS, TIER_LABELS, eloLabel, formatDecimal } from "@/lib/labels";
import type { Tone } from "@/lib/live-insights";
import { formatPercent } from "@/lib/meta-view";
import {
  isRemake,
  kdaLabel,
  winRate,
  type ChampionUsage,
  type Profile,
  type RankedSummary,
  type RecentMatch,
  type RiotIdParts,
} from "@/lib/profile";
import { profileSummary, profileTags, type ProfileSummary } from "@/lib/profile-insights";
import { RoleIcon } from "./meta-ui";
import { ResultsStrip, TagList } from "./player-tags";
import { ProfileRefresh } from "./profile-refresh";
import { TIER_BADGE, TIER_TEXT, TONE_TEXT } from "./status-style";
import { mainBaseClass, panelClass, primaryButtonClass, sectionTitleClass } from "./ui";
import { WinRateBar } from "./win-rate-bar";

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

type Champions = ReadonlyMap<number, ChampionInfo>;

interface ProfileViewProps {
  readonly profile: Profile;
  readonly champions: Champions;
  /** Ícone de perfil do Data Dragon. Null quando o Data Dragon não respondeu. */
  readonly iconUrl: string | null;
  /** Link para a partida ao vivo. Ausente quando a página está desligada. */
  readonly liveGameHref?: string;
  /** Riot ID do endereço, o mesmo que carregou o perfil: a atualização usa a mesma chave. */
  readonly requested: RiotIdParts;
  readonly renderedAtMs: number;
}

export function ProfileView({
  profile,
  champions,
  iconUrl,
  liveGameHref,
  requested,
  renderedAtMs,
}: ProfileViewProps) {
  const summary = profileSummary(profile.recent);
  const tags = profileTags(profile, summary, (championId) => {
    const usage = profile.topChampions.find((item) => item.championId === championId);
    return championName(championId, usage?.championName ?? null, champions);
  });

  return (
    <main id="conteudo" className={`${mainBaseClass} gap-6`}>
      <header className={`${panelClass} flex flex-wrap items-center gap-5 p-5`}>
        <div className="relative shrink-0">
          {iconUrl ? (
            <Image
              src={iconUrl}
              alt=""
              width={80}
              height={80}
              className="size-20 rounded-2xl border border-line"
              priority
            />
          ) : (
            <span aria-hidden="true" className="block size-20 rounded-2xl bg-raised" />
          )}
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-md border border-line bg-ink px-2 py-px text-xs font-semibold text-parchment tabular-nums">
            {profile.level}
          </span>
        </div>

        <div className="min-w-0">
          <p className="text-sm text-mist">
            {REGIONS[profile.region].label}, nível {profile.level}
          </p>
          <h1
            className="mt-0.5 font-display text-3xl font-semibold break-words text-parchment sm:text-4xl"
            translate="no"
          >
            {profile.riotId.gameName}
            <span className="text-mist">#{profile.riotId.tagLine}</span>
          </h1>
          {tags.length > 0 ? <TagList tags={tags} className="mt-3" /> : null}
        </div>

        <ProfileRefresh
          // O aviso de um jogador não passa para outro na navegação.
          key={`${profile.region}:${requested.gameName}#${requested.tagLine}`}
          region={profile.region}
          gameName={requested.gameName}
          tagLine={requested.tagLine}
          fetchedAtMs={profile.fetchedAtMs}
          renderedAtMs={renderedAtMs}
        >
          {liveGameHref ? (
            <Link
              href={liveGameHref}
              prefetch={false}
              className={`${primaryButtonClass} flex h-11 items-center gap-2 px-4 text-sm sm:h-10`}
            >
              <span aria-hidden="true" className="size-2 rounded-full bg-ink" />
              Ver partida ao vivo
            </Link>
          ) : null}
        </ProfileRefresh>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[21rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <RankCard title="Ranqueada solo/duo" id="solo" ranked={profile.ranked} />
          <RankCard title="Ranqueada flex" id="flex" ranked={profile.flex} showStreak />
          <ChampionsCard champions={profile.topChampions} names={champions} games={summary.games} />
        </div>

        <div className="flex flex-col gap-6">
          <FormCard summary={summary} />
          <MatchesCard
            matches={profile.recent}
            names={champions}
            unavailable={profile.unavailableMatches}
          />
        </div>
      </div>
    </main>
  );
}

/** Iniciais do elo no selo: "GM" para Grão-Mestre, a primeira letra nos outros. */
function tierInitials(tier: string): string {
  if (tier === "GRANDMASTER") return "GM";
  return (TIER_LABELS[tier] ?? tier).charAt(0);
}

function RankCard({
  title,
  id,
  ranked,
  showStreak = false,
}: {
  readonly title: string;
  readonly id: string;
  readonly ranked: RankedSummary | null;
  /** A sequência da solo/duo já está nas marcas do topo; a da flex aparece no próprio card. */
  readonly showStreak?: boolean;
}) {
  const headingId = `elo-${id}`;
  return (
    <section aria-labelledby={headingId} className={`${panelClass} p-4`}>
      <h2 id={headingId} className="text-sm font-medium text-mist">
        {title}
      </h2>

      {ranked === null ? (
        <p className="mt-2 text-parchment">Sem partidas ranqueadas nesta fila.</p>
      ) : (
        <>
          <div className="mt-3 flex items-center gap-4">
            <span
              aria-hidden="true"
              className={`grid size-14 shrink-0 place-items-center rounded-xl border font-display text-xl font-bold ${
                TIER_BADGE[ranked.tier] ?? "border-line bg-raised text-parchment"
              }`}
            >
              {tierInitials(ranked.tier)}
            </span>
            <div>
              <p
                className={`font-display text-2xl font-semibold ${TIER_TEXT[ranked.tier] ?? "text-parchment"}`}
              >
                {eloLabel(ranked)}
              </p>
              <p className="text-sm text-mist tabular-nums">{ranked.leaguePoints} PDL</p>
            </div>
          </div>
          <div className="mt-3">
            <WinRateBar wins={ranked.wins} losses={ranked.losses} size="md" />
          </div>
          {showStreak && ranked.hotStreak ? (
            <TagList
              className="mt-3"
              tags={[
                {
                  id: `hot-streak-${id}`,
                  label: "Em sequência de vitórias",
                  tone: "good",
                  detail: "A Riot marca três ou mais vitórias seguidas na fila.",
                },
              ]}
            />
          ) : null}
        </>
      )}
    </section>
  );
}

/** Começo das frases sobre a amostra: com uma partida só, o plural não serve. */
function inRecentRanked(games: number): string {
  return games === 1
    ? "Em 1 partida ranqueada solo/duo"
    : `Nas últimas ${games} ranqueadas solo/duo`;
}

function ChampionsCard({
  champions,
  names,
  games,
}: {
  readonly champions: readonly ChampionUsage[];
  readonly names: Champions;
  /** Partidas sem remake, de onde saíram os campeões. */
  readonly games: number;
}) {
  return (
    <section aria-labelledby="campeoes" className={`${panelClass} p-4`}>
      <h2 id="campeoes" className={sectionTitleClass}>
        Campeões mais jogados
      </h2>
      {games > 0 ? <p className="mt-0.5 text-sm text-mist">{inRecentRanked(games)}.</p> : null}

      {champions.length === 0 ? (
        <p className="mt-3 text-parchment">Nenhuma ranqueada solo/duo recente.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {champions.map((usage) => {
            const tone = championTone(usage.wins, usage.games);
            return (
              <li key={usage.championId} className="flex items-center gap-3">
                <ChampionIcon championId={usage.championId} names={names} size={36} />
                <span className="min-w-0 flex-1 font-medium wrap-break-word text-parchment">
                  {championName(usage.championId, usage.championName, names)}
                </span>
                <span className="text-right text-sm tabular-nums">
                  <span className={`block font-semibold ${TONE_TEXT[tone]}`}>
                    {formatPercent(winRate(usage.wins, usage.games))}
                  </span>
                  <span className="block text-xs text-mist">
                    {usage.games} {usage.games === 1 ? "jogo" : "jogos"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Cor da taxa com um campeão. A amostra por campeão é pequena (até 20 partidas), então a régua é
 * mais larga que a da fila: verde a partir de 60%, vermelho abaixo de 40%, com três jogos ou mais.
 */
function championTone(wins: number, games: number): Tone {
  if (games < 3) return "neutral";
  const rate = wins / games;
  if (rate >= 0.6) return "good";
  if (rate < 0.4) return "bad";
  return "neutral";
}

/**
 * Forma recente: resultados em sequência, taxa de vitória, KDA médio e posições jogadas. É o mesmo
 * resumo que a partida ao vivo mostra de cada jogador.
 */
function FormCard({ summary }: { readonly summary: ProfileSummary }) {
  if (summary.games === 0) return null;
  const { average, kda, positions, games } = summary;

  return (
    <section aria-labelledby="forma" className={`${panelClass} p-4`}>
      <h2 id="forma" className={sectionTitleClass}>
        Forma recente
      </h2>
      <p className="mt-0.5 text-sm text-mist">{inRecentRanked(games)}, sem remakes.</p>

      <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-[auto_auto_minmax(0,1fr)]">
        <div>
          <h3 className="text-xs text-mist">Resultados, da mais recente</h3>
          <div className="mt-2 text-sm text-parchment tabular-nums">
            <ResultsStrip results={summary.results} size="md" />
          </div>
          <div className="mt-2">
            <WinRateBar wins={summary.wins} losses={games - summary.wins} size="md" />
          </div>
        </div>

        <div>
          <h3 className="text-xs text-mist">KDA médio</h3>
          {average === null || kda === null ? (
            <p className="mt-2 text-sm text-mist">Sem placar</p>
          ) : (
            <>
              <p className="mt-2 font-display text-2xl font-semibold text-parchment tabular-nums">
                {formatDecimal(average.kills)} <span className="text-mist">/</span>{" "}
                <span className="text-bad">{formatDecimal(average.deaths)}</span>{" "}
                <span className="text-mist">/</span> {formatDecimal(average.assists)}
              </p>
              <p className={`text-sm font-semibold tabular-nums ${TONE_TEXT[kdaTone(kda)]}`}>
                {formatDecimal(kda)} KDA
              </p>
            </>
          )}
        </div>

        <div>
          <h3 className="text-xs text-mist">Posições</h3>
          <ul className="mt-2 flex flex-col gap-1.5">
            {positions.map((item) => (
              <li key={item.position} className="flex items-center gap-2 text-sm">
                <RoleIcon role={item.position} className="size-4 text-mist" />
                <span className="w-16 shrink-0 text-parchment">
                  {POSITION_LABELS[item.position] ?? item.position}
                </span>
                <span
                  aria-hidden="true"
                  className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-line"
                >
                  <span
                    className="block h-full bg-gold"
                    style={{ width: `${(item.games / games) * 100}%` }}
                  />
                </span>
                <span className="shrink-0 text-right whitespace-nowrap text-mist tabular-nums">
                  {item.games} {item.games === 1 ? "jogo" : "jogos"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function MatchesCard({
  matches,
  names,
  unavailable,
}: {
  readonly matches: readonly RecentMatch[];
  readonly names: Champions;
  readonly unavailable: number;
}) {
  // Remake não vale PDL: fica fora do placar.
  const counted = matches.filter((match) => !isRemake(match));
  const wins = counted.filter((match) => match.win).length;

  return (
    <section aria-labelledby="partidas" className={`${panelClass} p-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="partidas" className={sectionTitleClass}>
          Partidas recentes
        </h2>
        {counted.length > 0 ? (
          <p className="text-sm text-mist tabular-nums">
            {wins}V {counted.length - wins}D{" "}
            {counted.length === 1 ? "em 1 partida ranqueada" : `nas últimas ${counted.length}`}
          </p>
        ) : null}
      </div>

      {matches.length === 0 ? (
        <p className="mt-3 text-parchment">Nenhuma ranqueada solo/duo recente.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-1.5">
          {matches.map((match) => (
            <MatchRow key={match.matchId} match={match} names={names} />
          ))}
        </ul>
      )}

      {unavailable > 0 ? (
        <p className="mt-3 text-sm text-mist">
          {unavailable === 1
            ? "1 partida não pôde ser carregada."
            : `${unavailable} partidas não puderam ser carregadas.`}
        </p>
      ) : null}
    </section>
  );
}

/** KDA (abates mais assistências, por morte). Sem mortes, divide por um, como os clientes fazem. */
function kdaRatio(match: RecentMatch): number | null {
  if (match.kills === null || match.deaths === null || match.assists === null) return null;
  return (match.kills + match.assists) / Math.max(match.deaths, 1);
}

function kdaTone(ratio: number): Tone {
  if (ratio >= 3) return "good";
  if (ratio < 1.5) return "bad";
  return "neutral";
}

/** Vitória em verde, derrota em vermelho e remake em cinza. */
function resultStyle(match: RecentMatch): { label: string; row: string; text: string } {
  if (isRemake(match))
    return { label: "Remake", row: "border-l-mist bg-raised/40", text: "text-mist" };
  return match.win
    ? { label: "Vitória", row: "border-l-good bg-good/5", text: "text-good" }
    : { label: "Derrota", row: "border-l-bad bg-bad/5", text: "text-bad" };
}

function MatchRow({ match, names }: { readonly match: RecentMatch; readonly names: Champions }) {
  const remake = isRemake(match);
  const ratio = remake ? null : kdaRatio(match);
  const position = match.position ? POSITION_LABELS[match.position] : undefined;
  const result = resultStyle(match);

  return (
    <li
      className={`grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-lg border-l-4 px-3 py-2 sm:grid-cols-[4.5rem_minmax(0,1fr)_7rem_6.5rem] ${result.row}`}
    >
      <div>
        <p className={`font-semibold ${result.text}`}>{result.label}</p>
        <p className="text-xs text-mist tabular-nums">
          {Math.round(match.durationSeconds / 60)} min
        </p>
      </div>

      {/* No celular o campeão ocupa a linha e o KDA desce, para o nome não ser cortado. */}
      <div className="col-span-2 flex min-w-0 items-center gap-3 sm:col-span-1">
        <ChampionIcon championId={match.championId} names={names} size={40} />
        <div className="min-w-0">
          <p className="font-medium wrap-break-word text-parchment">
            {championName(match.championId, match.championName, names)}
          </p>
          {position && match.position ? (
            <p className="flex items-center gap-1 text-xs text-mist">
              <RoleIcon role={match.position} className="size-3.5" />
              {position}
            </p>
          ) : null}
        </div>
      </div>

      <div className="col-span-2 flex items-baseline gap-2 tabular-nums sm:col-span-1 sm:block sm:text-right">
        <p className="font-semibold text-parchment">
          {kdaLabel(match.kills, match.deaths, match.assists)}
        </p>
        {ratio !== null ? (
          <p className={`text-xs ${TONE_TEXT[kdaTone(ratio)]}`}>{formatDecimal(ratio)} KDA</p>
        ) : null}
      </div>

      <p className="text-right text-xs text-mist tabular-nums">
        {dateFormat.format(new Date(match.playedAtMs))}
      </p>
    </li>
  );
}

function championName(championId: number, fallback: string | null, names: Champions): string {
  return names.get(championId)?.name ?? fallback ?? `Campeão ${championId}`;
}

function ChampionIcon({
  championId,
  names,
  size,
}: {
  readonly championId: number;
  readonly names: Champions;
  readonly size: number;
}) {
  const info = names.get(championId);
  if (!info) {
    return (
      <span
        aria-hidden="true"
        className="block shrink-0 rounded-lg bg-line"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <Image src={info.icon} alt="" width={size} height={size} className="shrink-0 rounded-lg" />
  );
}
