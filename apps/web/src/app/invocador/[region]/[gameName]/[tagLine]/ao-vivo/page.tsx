import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RiotApiError } from "@lol/riot/errors";
import { isRegionId, REGIONS } from "@lol/shared/regions";
import { LiveGameLoading, LiveGameView } from "@/components/live-game-view";
import { linkClass, mainBaseClass, mainClass, pageTitleClass, panelClass } from "@/components/ui";
import { isLiveGameEnabled, resolveAccount, type ResolvedAccount } from "@/lib/live-game";
import { decodeRiotIdSegment, parseRiotId } from "@/lib/profile";

export const dynamic = "force-dynamic";

interface LiveGamePageProps {
  readonly params: Promise<{
    readonly region: string;
    readonly gameName: string;
    readonly tagLine: string;
  }>;
}

export async function generateMetadata({ params }: LiveGamePageProps): Promise<Metadata> {
  const { gameName, tagLine } = await params;
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  return {
    title: riotId
      ? `Partida de ${riotId.gameName}#${riotId.tagLine} | LoL Analytics BR`
      : "Partida ao vivo | LoL Analytics BR",
  };
}

/** Partida ao vivo de um Riot ID. Fica desligada enquanto a chave for de desenvolvimento. */
export default async function LiveGamePage({ params }: LiveGamePageProps) {
  if (!isLiveGameEnabled()) notFound();

  const { region: regionParam, gameName, tagLine } = await params;
  const region = isRegionId(regionParam) && REGIONS[regionParam].enabled ? regionParam : null;
  const riotId = parseRiotId(decodeRiotIdSegment(gameName), decodeRiotIdSegment(tagLine));
  if (region === null || riotId === null) notFound();

  const profileHref = `/invocador/${region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}`;

  let account: ResolvedAccount;
  try {
    account = await resolveAccount(region, riotId.gameName, riotId.tagLine);
  } catch (error) {
    if (error instanceof RiotApiError && error.status === 404) notFound();
    console.error("Falha ao resolver o Riot ID da partida ao vivo", { region, error });
    return (
      <main id="conteudo" className={mainClass}>
        <section className={`${panelClass} max-w-2xl p-6`}>
          <h1 className={pageTitleClass}>Busca indisponível</h1>
          <p className="mt-3 text-mist">
            A Riot não respondeu agora. Tente de novo em alguns minutos.
          </p>
        </section>
      </main>
    );
  }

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
        <Link href={profileHref} className={linkClass}>
          Ver perfil
        </Link>
      </header>

      <Suspense fallback={<LiveGameLoading />}>
        <LiveGameView region={region} puuid={account.puuid} profileHref={profileHref} />
      </Suspense>
    </main>
  );
}
