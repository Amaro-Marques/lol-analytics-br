import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RiotIdSearch } from "@/components/riot-id-search";
import { mainClass, pageTitleClass, panelClass } from "@/components/ui";
import { isLiveGameEnabled } from "@/lib/live-game";
import { parseRiotIdInput } from "@/lib/profile";
import { getDefaultRegion, resolveServedRegion } from "@/lib/regions";
import { searchFailure } from "@/lib/search";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Busca | LoL Analytics BR",
};

interface BuscaPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function single(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

/**
 * Recebe os formulários de busca (GET) e leva ao perfil, ou à partida ao vivo quando o formulário
 * pede (`destino=ao-vivo`). Sem entrada válida, explica o formato.
 */
export default async function BuscaPage({ searchParams }: BuscaPageProps) {
  const params = await searchParams;
  const regionInput = single(params.region) || getDefaultRegion();
  const resolved = resolveServedRegion(regionInput);
  const region = resolved.status === "served" ? resolved.region : null;
  const rawRiotId = single(params.riotId);
  const riotId = parseRiotIdInput(rawRiotId);
  const live = single(params.destino) === "ao-vivo" && isLiveGameEnabled();

  if (region !== null && riotId !== null) {
    const profile = `/invocador/${region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}`;
    redirect(live ? `${profile}/ao-vivo` : profile);
  }

  const failure = searchFailure({
    regionValid: region !== null,
    regionUnsupported: resolved.status === "unsupported",
    riotIdValid: riotId !== null,
    riotIdEmpty: rawRiotId.trim() === "",
  });

  return (
    <main id="conteudo" className={mainClass}>
      <div className="max-w-2xl">
        <h1 className={pageTitleClass}>{failure.title}</h1>
        <p className="mt-3 text-mist" role={failure.alert ? "alert" : undefined}>
          {failure.detail}
        </p>
      </div>
      <div className={`${panelClass} max-w-2xl p-5 sm:p-6`}>
        <RiotIdSearch
          variant="hero"
          id="busca-erro"
          destination={live ? "ao-vivo" : "perfil"}
          defaultRiotId={rawRiotId}
          defaultRegion={region ?? getDefaultRegion()}
        />
      </div>
    </main>
  );
}
