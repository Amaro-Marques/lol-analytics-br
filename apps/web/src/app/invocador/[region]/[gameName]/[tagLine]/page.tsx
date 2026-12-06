import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RiotApiError } from "@lol/riot/errors";
import { isRegionId, REGIONS } from "@lol/shared/regions";
import { ProfileView } from "@/components/profile-view";
import { linkClass, mainClass, pageTitleClass, panelClass } from "@/components/ui";
import { loadChampionIndex, profileIconUrl, type ChampionInfo } from "@/lib/ddragon";
import { isLiveGameEnabled } from "@/lib/live-game";
import { decodeRiotIdSegment, loadProfile, parseRiotId, type Profile } from "@/lib/profile";

export const dynamic = "force-dynamic";

interface ProfilePageProps {
  readonly params: Promise<{
    readonly region: string;
    readonly gameName: string;
    readonly tagLine: string;
  }>;
}

export async function generateMetadata({ params }: ProfilePageProps): Promise<Metadata> {
  const { gameName, tagLine } = await params;
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  return {
    title: riotId
      ? `${riotId.gameName}#${riotId.tagLine} | LoL Analytics BR`
      : "Invocador | LoL Analytics BR",
  };
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { region: regionParam, gameName, tagLine } = await params;
  const region = isRegionId(regionParam) && REGIONS[regionParam].enabled ? regionParam : null;
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  if (region === null || riotId === null) notFound();

  let profile: Profile;
  try {
    profile = await loadProfile(region, riotId.gameName, riotId.tagLine);
  } catch (error) {
    // Conta inexistente vira 404. Qualquer outra falha mostra o aviso e vai para o log do servidor.
    if (error instanceof RiotApiError && error.status === 404) notFound();
    console.error("Falha ao carregar o perfil", { region, status: errorStatus(error), error });
    return <ProfileUnavailable />;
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
    ? `/invocador/${region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}/ao-vivo`
    : undefined;

  return (
    <ProfileView
      profile={profile}
      champions={champions}
      iconUrl={iconUrl}
      liveGameHref={liveGameHref}
    />
  );
}

function errorStatus(error: unknown): number | null {
  return error instanceof RiotApiError ? error.status : null;
}

function ProfileUnavailable() {
  return (
    <main id="conteudo" className={mainClass}>
      <section className={`${panelClass} max-w-2xl p-6`}>
        <h1 className={pageTitleClass}>Busca indisponível</h1>
        <p className="mt-3 text-mist">
          A Riot não respondeu agora. Tente de novo em alguns minutos.
        </p>
        <Link href="/" className={`mt-5 inline-block ${linkClass}`}>
          Voltar ao início
        </Link>
      </section>
    </main>
  );
}
