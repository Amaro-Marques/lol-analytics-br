import Image from "next/image";
import Link from "next/link";
import { REGIONS } from "@lol/shared/regions";
import type { ChampionInfo } from "@/lib/ddragon";
import { formatPercent } from "@/lib/meta-view";
import {
  kdaLabel,
  RECENT_MATCH_COUNT,
  winRate,
  type ChampionUsage,
  type Profile,
  type RankedSummary,
  type RecentMatch,
} from "@/lib/profile";

const TIER_LABELS: Record<string, string> = {
  IRON: "Ferro",
  BRONZE: "Bronze",
  SILVER: "Prata",
  GOLD: "Ouro",
  PLATINUM: "Platina",
  EMERALD: "Esmeralda",
  DIAMOND: "Diamante",
  MASTER: "Mestre",
  GRANDMASTER: "Grão-Mestre",
  CHALLENGER: "Desafiante",
};

export const POSITION_LABELS: Record<string, string> = {
  TOP: "Topo",
  JUNGLE: "Selva",
  MIDDLE: "Meio",
  BOTTOM: "Atirador",
  UTILITY: "Suporte",
};

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

const sectionClass = "border-t border-line pt-6";
const headingClass = "font-display text-xl text-parchment";
const headerClass = "py-2 pr-4 text-right font-normal first:text-left";
const cellClass = "py-3 pr-4 text-right tabular-nums text-parchment first:text-left";
const muteClass = "py-3 pr-4 text-right tabular-nums text-mist first:text-left";

interface ProfileViewProps {
  readonly profile: Profile;
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  /** Link para a partida ao vivo. Ausente quando a página está desligada. */
  readonly liveGameHref?: string;
}

export function ProfileView({ profile, champions, liveGameHref }: ProfileViewProps) {
  const name = `${profile.riotId.gameName}#${profile.riotId.tagLine}`;

  return (
    <>
      <header className="mx-auto w-full max-w-5xl px-6 pt-10 pb-8">
        <Link
          href="/"
          className="font-display text-3xl text-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          translate="no"
        >
          LoL Analytics BR
        </Link>
        <h1 className="mt-8 font-display text-3xl text-balance text-parchment">{name}</h1>
        <p className="mt-2 text-mist">
          {REGIONS[profile.region].label} · Nível {profile.level}
        </p>
        {liveGameHref ? (
          <Link
            href={liveGameHref}
            className="mt-4 inline-block w-fit text-parchment underline underline-offset-4 hover:text-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            Partida ao vivo
          </Link>
        ) : null}
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 pb-16"
      >
        <RankedSection ranked={profile.ranked} />
        <ChampionsSection champions={profile.topChampions} names={champions} />
        <MatchesSection matches={profile.recent} names={champions} />

        {profile.unavailableMatches > 0 ? (
          <p className="text-sm text-mist">
            {profile.unavailableMatches} partida(s) não puderam ser carregadas.
          </p>
        ) : null}
      </main>
    </>
  );
}

function RankedSection({ ranked }: { readonly ranked: RankedSummary | null }) {
  return (
    <section aria-labelledby="ranqueada" className={sectionClass}>
      <h2 id="ranqueada" className={headingClass}>
        Ranqueada solo/duo
      </h2>

      {ranked === null ? (
        <p className="mt-4 text-mist">Sem ranqueada solo/duo.</p>
      ) : (
        <dl className="mt-4 grid gap-6 sm:grid-cols-4">
          <Stat label="Elo" value={eloLabel(ranked)} />
          <Stat label="PDL" value={String(ranked.leaguePoints)} />
          <Stat label="Vitórias" value={String(ranked.wins)} />
          <Stat
            label="Taxa de vitória"
            value={formatPercent(winRate(ranked.wins, ranked.wins + ranked.losses))}
          />
        </dl>
      )}
    </section>
  );
}

function ChampionsSection({
  champions,
  names,
}: {
  readonly champions: readonly ChampionUsage[];
  readonly names: ReadonlyMap<number, ChampionInfo>;
}) {
  return (
    <section aria-labelledby="campeoes" className={sectionClass}>
      <h2 id="campeoes" className={headingClass}>
        Campeões mais jogados
      </h2>
      <p className="mt-1 text-sm text-mist">
        Nas últimas {RECENT_MATCH_COUNT} partidas ranqueadas solo/duo.
      </p>

      {champions.length === 0 ? (
        <p className="mt-4 text-mist">Nenhuma partida ranqueada solo/duo recente.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-sm">
            <caption className="sr-only">Campeões mais jogados nas partidas recentes</caption>
            <thead className="border-b border-line text-mist">
              <tr>
                <th scope="col" className="py-2 pr-4 text-left font-normal">
                  Campeão
                </th>
                <th scope="col" className={headerClass}>
                  Jogos
                </th>
                <th scope="col" className={headerClass}>
                  Vitórias
                </th>
                <th scope="col" className={headerClass}>
                  Taxa
                </th>
              </tr>
            </thead>
            <tbody>
              {champions.map((usage) => (
                <tr key={usage.championId} className="border-b border-line/60">
                  <td className="py-3 pr-4">
                    <ChampionName
                      championId={usage.championId}
                      fallback={usage.championName}
                      names={names}
                    />
                  </td>
                  <td className={cellClass}>{usage.games}</td>
                  <td className={cellClass}>{usage.wins}</td>
                  <td className={cellClass}>{formatPercent(winRate(usage.wins, usage.games))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function MatchesSection({
  matches,
  names,
}: {
  readonly matches: readonly RecentMatch[];
  readonly names: ReadonlyMap<number, ChampionInfo>;
}) {
  return (
    <section aria-labelledby="partidas" className={sectionClass}>
      <h2 id="partidas" className={headingClass}>
        Partidas recentes
      </h2>

      {matches.length === 0 ? (
        <p className="mt-4 text-mist">Nenhuma partida ranqueada solo/duo recente.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse text-sm">
            <caption className="sr-only">Partidas ranqueadas solo/duo mais recentes</caption>
            <thead className="border-b border-line text-mist">
              <tr>
                <th scope="col" className="py-2 pr-4 text-left font-normal">
                  Resultado
                </th>
                <th scope="col" className="py-2 pr-4 text-left font-normal">
                  Campeão
                </th>
                <th scope="col" className={headerClass}>
                  K/M/A
                </th>
                <th scope="col" className={headerClass}>
                  Posição
                </th>
                <th scope="col" className={headerClass}>
                  Duração
                </th>
                <th scope="col" className={headerClass}>
                  Data
                </th>
              </tr>
            </thead>
            <tbody>
              {matches.map((match) => (
                <tr key={match.matchId} className="border-b border-line/60">
                  <td
                    className={`py-3 pr-4 font-semibold ${match.win ? "text-gold-soft" : "text-mist"}`}
                  >
                    {match.win ? "Vitória" : "Derrota"}
                  </td>
                  <td className="py-3 pr-4">
                    <ChampionName
                      championId={match.championId}
                      fallback={match.championName}
                      names={names}
                    />
                  </td>
                  <td className={cellClass}>
                    {kdaLabel(match.kills, match.deaths, match.assists)}
                  </td>
                  <td className={muteClass}>
                    {match.position ? (POSITION_LABELS[match.position] ?? "—") : "—"}
                  </td>
                  <td className={muteClass}>{Math.round(match.durationSeconds / 60)} min</td>
                  <td className={muteClass}>{dateFormat.format(new Date(match.playedAtMs))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ChampionName({
  championId,
  fallback,
  names,
}: {
  readonly championId: number;
  readonly fallback: string | null;
  readonly names: ReadonlyMap<number, ChampionInfo>;
}) {
  const info = names.get(championId);
  const name = info?.name ?? fallback ?? `Campeão ${championId}`;

  return (
    <span className="flex items-center gap-3">
      {info ? (
        <Image src={info.icon} alt="" width={32} height={32} className="rounded-sm" />
      ) : (
        <span aria-hidden="true" className="size-8 rounded-sm bg-line" />
      )}
      <span className="text-parchment">{name}</span>
    </span>
  );
}

function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div>
      <dt className="text-sm text-mist">{label}</dt>
      <dd className="mt-1 font-display text-2xl text-parchment tabular-nums">{value}</dd>
    </div>
  );
}

export function eloLabel(ranked: RankedSummary): string {
  const tier = TIER_LABELS[ranked.tier] ?? ranked.tier;
  return ranked.division ? `${tier} ${ranked.division}` : tier;
}
