import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RiotApiError } from "@lol/riot/errors";
import { isRegionId, REGIONS } from "@lol/shared/regions";
import { LiveGameLoading, LiveGameView } from "@/components/live-game-view";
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
    return <LiveGameShellUnavailable />;
  }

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
        <h1 className="mt-8 font-display text-3xl text-balance text-parchment">
          {account.riotId.gameName}#{account.riotId.tagLine}
        </h1>
        <p className="mt-2 text-mist">
          {REGIONS[region].label} ·{" "}
          <Link
            href={profileHref}
            className="text-parchment underline underline-offset-4 hover:text-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            Voltar ao perfil
          </Link>
        </p>
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 pb-16"
      >
        <Suspense fallback={<LiveGameLoading />}>
          <LiveGameView region={region} puuid={account.puuid} profileHref={profileHref} />
        </Suspense>
      </main>
    </>
  );
}

function LiveGameShellUnavailable() {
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
