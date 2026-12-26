import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RiotApiError } from "@lol/riot/errors";
import type { RegionId } from "@lol/shared/regions";
import { ProfilePageLoading } from "@/components/page-loading";
import { ProfileView } from "@/components/profile-view";
import { StatusPanel } from "@/components/status-panel";
import { SummonerMissing } from "@/components/summoner-missing";
import { loadChampionIndex, profileIconUrl, type ChampionInfo } from "@/lib/ddragon";
import { isLiveGameEnabled } from "@/lib/live-game";
import { logFailure } from "@/lib/log-failure";
import { decodeRiotIdSegment, loadProfile, parseRiotId, type Profile } from "@/lib/profile";
import { isSummonerNotFound } from "@/lib/profile-missing";
import { servedRegionId } from "@/lib/regions";
import { riotFailure } from "@/lib/riot-failure";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";

export const dynamic = "force-dynamic";

interface ProfilePageProps {
  readonly params: Promise<{
    readonly region: string;
    readonly gameName: string;
    readonly tagLine: string;
  }>;
}

export async function generateMetadata({ params }: ProfilePageProps): Promise<Metadata> {
  const { region: regionParam, gameName, tagLine } = await params;
  const region = servedRegionId(regionParam);
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  if (region === null || riotId === null) return NOT_FOUND_METADATA;
  const title = `${riotId.gameName}#${riotId.tagLine} | LoL Analytics BR`;

  try {
    await loadProfile(region, riotId.gameName, riotId.tagLine);
  } catch (error) {
    if (error instanceof RiotApiError && error.status === 404) {
      return { title, robots: { index: false } };
    }
  }
  return { title };
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { region: regionParam, gameName, tagLine } = await params;
  const region = servedRegionId(regionParam);
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  if (region === null || riotId === null) notFound();

  return (
    <Suspense fallback={<ProfilePageLoading gameName={riotId.gameName} tagLine={riotId.tagLine} />}>
      <ProfileContent region={region} gameName={riotId.gameName} tagLine={riotId.tagLine} />
    </Suspense>
  );
}

async function ProfileContent({
  region,
  gameName,
  tagLine,
}: {
  readonly region: RegionId;
  readonly gameName: string;
  readonly tagLine: string;
}) {
  let profile: Profile;
  try {
    profile = await loadProfile(region, gameName, tagLine);
  } catch (error) {
    // Conta inexistente. O notFound() genérico não recebe o Riot ID buscado. A resposta já
    // começou no Suspense do esqueleto, então o HTTP continua 200, como o notFound() daqui faria.
    if (error instanceof RiotApiError && error.status === 404) {
      return (
        <SummonerMissing
          region={region}
          gameName={gameName}
          tagLine={tagLine}
          destination="perfil"
          withoutLol={isSummonerNotFound(error)}
        />
      );
    }
    logFailure("Falha ao carregar o perfil", region, error, { status: errorStatus(error), error });
    const failure = riotFailure(error);
    return <StatusPanel title={failure.title} detail={failure.detail} alert />;
  }

  // Os nomes dos campeões vêm do Data Dragon da versão mais recente das partidas listadas.
  const patch = profile.recent[0]?.patch;
  const [champions, iconUrl] = await Promise.all([
    patch === undefined
      ? Promise.resolve<ReadonlyMap<number, ChampionInfo>>(new Map())
      : loadChampionIndex(patch),
    profileIconUrl(profile.profileIconId),
  ]);

  const liveGameHref = isLiveGameEnabled()
    ? `/invocador/${region}/${encodeURIComponent(profile.riotId.gameName)}/${encodeURIComponent(profile.riotId.tagLine)}/ao-vivo`
    : undefined;

  return (
    <ProfileView
      profile={profile}
      champions={champions}
      iconUrl={iconUrl}
      liveGameHref={liveGameHref}
      requested={{ gameName, tagLine }}
      renderedAtMs={requestTimeMs()}
    />
  );
}

/** A página é dinâmica: cada requisição renderiza uma vez, com a sua hora. */
function requestTimeMs(): number {
  return Date.now();
}

function errorStatus(error: unknown): number | null {
  return error instanceof RiotApiError ? error.status : null;
}
