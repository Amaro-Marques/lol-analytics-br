import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RiotApiError } from "@lol/riot/errors";
import { isRegionId, REGIONS } from "@lol/shared/regions";
import { ProfileView } from "@/components/profile-view";
import { loadChampionIndex, type ChampionInfo } from "@/lib/ddragon";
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
  const champions: ReadonlyMap<number, ChampionInfo> =
    patch === undefined ? new Map() : await loadChampionIndex(patch);

  const liveGameHref = isLiveGameEnabled()
    ? `/invocador/${region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}/ao-vivo`
    : undefined;

  return <ProfileView profile={profile} champions={champions} liveGameHref={liveGameHref} />;
}

function errorStatus(error: unknown): number | null {
  return error instanceof RiotApiError ? error.status : null;
}

function ProfileUnavailable() {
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
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 pb-16"
      >
        <h1 className="font-display text-2xl text-balance text-parchment">Busca indisponível</h1>
        <p className="max-w-xl text-mist">
          A Riot não respondeu agora. Tente de novo em alguns minutos.
        </p>
        <Link
          href="/"
          className="w-fit text-parchment underline underline-offset-4 hover:text-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          Voltar à busca
        </Link>
      </main>
    </>
  );
}
