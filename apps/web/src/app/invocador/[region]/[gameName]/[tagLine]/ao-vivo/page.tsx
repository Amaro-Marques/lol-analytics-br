import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RiotApiError } from "@lol/riot/errors";
import { REGIONS, type RegionId } from "@lol/shared/regions";
import { LiveGameLoading, LiveGameView } from "@/components/live-game-view";
import { StatusPanel } from "@/components/status-panel";
import { SummonerMissing } from "@/components/summoner-missing";
import { linkClass, mainBaseClass, pageTitleClass, textTargetClass } from "@/components/ui";
import { isLiveGameEnabled, resolveAccount, type ResolvedAccount } from "@/lib/live-game";
import { logFailure } from "@/lib/log-failure";
import { decodeRiotIdSegment, parseRiotId, type RiotIdParts } from "@/lib/profile";
import { servedRegionId } from "@/lib/regions";
import { riotFailure } from "@/lib/riot-failure";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";

export const dynamic = "force-dynamic";

interface LiveGamePageProps {
  readonly params: Promise<{
    readonly region: string;
    readonly gameName: string;
    readonly tagLine: string;
  }>;
}

export async function generateMetadata({ params }: LiveGamePageProps): Promise<Metadata> {
  const { region: regionParam, gameName, tagLine } = await params;
  const region = servedRegionId(regionParam);
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  if (!isLiveGameEnabled() || region === null || riotId === null) return NOT_FOUND_METADATA;
  const title = `Partida de ${riotId.gameName}#${riotId.tagLine} | LoL Analytics BR`;

  try {
    await resolveAccount(region, riotId.gameName, riotId.tagLine);
  } catch (error) {
    if (error instanceof RiotApiError && error.status === 404) {
      return { title, robots: { index: false } };
    }
  }
  return { title };
}

/** Partida ao vivo de um Riot ID. Fica desligada enquanto a chave for de desenvolvimento. */
export default async function LiveGamePage({ params }: LiveGamePageProps) {
  if (!isLiveGameEnabled()) notFound();

  const { region: regionParam, gameName, tagLine } = await params;
  const region = servedRegionId(regionParam);
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  if (region === null || riotId === null) notFound();

  return (
    <Suspense fallback={<LivePageLoading region={region} riotId={riotId} />}>
      <LiveGameContent region={region} riotId={riotId} />
    </Suspense>
  );
}

function LivePageLoading({
  region,
  riotId,
}: {
  readonly region: RegionId;
  readonly riotId: RiotIdParts;
}) {
  return (
    <main id="conteudo" aria-busy="true" className={`${mainBaseClass} gap-5`}>
      <header>
        <p className="text-sm text-mist">Partida ao vivo, {REGIONS[region].label}</p>
        <h1 className={`${pageTitleClass} mt-1`} translate="no">
          {riotId.gameName}
          <span className="text-mist">#{riotId.tagLine}</span>
        </h1>
      </header>
      <LiveGameLoading />
    </main>
  );
}

async function LiveGameContent({
  region,
  riotId,
}: {
  readonly region: RegionId;
  readonly riotId: RiotIdParts;
}) {
  let account: ResolvedAccount;
  try {
    account = await resolveAccount(region, riotId.gameName, riotId.tagLine);
  } catch (error) {
    // O notFound() genérico não mostra o Riot ID buscado.
    if (error instanceof RiotApiError && error.status === 404) {
      return (
        <SummonerMissing
          region={region}
          gameName={riotId.gameName}
          tagLine={riotId.tagLine}
          destination="ao-vivo"
        />
      );
    }
    logFailure("Falha ao resolver o Riot ID da partida ao vivo", region, error, { error });
    const failure = riotFailure(error);
    return <StatusPanel title={failure.title} detail={failure.detail} alert />;
  }

  const profileHref = `/invocador/${region}/${encodeURIComponent(account.riotId.gameName)}/${encodeURIComponent(account.riotId.tagLine)}`;

  return (
    <main id="conteudo" className={`${mainBaseClass} gap-5`}>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <p className="text-sm text-mist">Partida ao vivo, {REGIONS[region].label}</p>
          <h1 className={`${pageTitleClass} mt-1`} translate="no">
            {account.riotId.gameName}
            <span className="text-mist">#{account.riotId.tagLine}</span>
          </h1>
        </div>
        <Link href={profileHref} prefetch={false} className={`${linkClass} ${textTargetClass}`}>
          Ver perfil
        </Link>
      </header>

      <Suspense fallback={<LiveGameLoading />}>
        <LiveGameView region={region} puuid={account.puuid} profileHref={profileHref} />
      </Suspense>
    </main>
  );
}
