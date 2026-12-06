import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isRegionId, REGIONS } from "@lol/shared/regions";
import { RiotIdSearch } from "@/components/riot-id-search";
import { mainClass, pageTitleClass, panelClass } from "@/components/ui";
import { isLiveGameEnabled } from "@/lib/live-game";
import { parseRiotIdInput } from "@/lib/profile";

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
  const regionInput = single(params.region) || "br1";
  const region = isRegionId(regionInput) && REGIONS[regionInput].enabled ? regionInput : null;
  const riotId = parseRiotIdInput(single(params.riotId));
  const live = single(params.destino) === "ao-vivo" && isLiveGameEnabled();

  if (region !== null && riotId !== null) {
    const profile = `/invocador/${region}/${encodeURIComponent(riotId.gameName)}/${encodeURIComponent(riotId.tagLine)}`;
    redirect(live ? `${profile}/ao-vivo` : profile);
  }

  return (
    <main id="conteudo" className={mainClass}>
      <div className="max-w-2xl">
        <h1 className={pageTitleClass}>Riot ID inválido</h1>
        <p className="mt-3 text-mist">
          Informe o Riot ID completo, no formato Nome#TAG. O nome tem de 3 a 16 caracteres, e a tag,
          de 3 a 5 letras ou números.
        </p>
      </div>
      <div className={`${panelClass} max-w-2xl p-5 sm:p-6`}>
        <RiotIdSearch variant="hero" id="busca-erro" destination={live ? "ao-vivo" : "perfil"} />
      </div>
    </main>
  );
}
