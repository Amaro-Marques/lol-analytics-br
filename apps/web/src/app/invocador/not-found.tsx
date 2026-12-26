import Link from "next/link";
import { RiotIdSearch } from "@/components/riot-id-search";
import { linkClass, mainClass, pageTitleClass, panelClass, textTargetClass } from "@/components/ui";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";

export const metadata = NOT_FOUND_METADATA;

/** Endereço de invocador que não dá para atender: Riot ID fora do formato ou região desconhecida. */
export default function InvocadorNotFound() {
  return (
    <main id="conteudo" className={mainClass}>
      <section className={`${panelClass} max-w-2xl p-6`}>
        <h1 className={pageTitleClass}>Página não encontrada</h1>
        <p className="mt-3 text-mist">
          Esse endereço de invocador não existe. O Riot ID tem o formato{" "}
          <span translate="no">Nome#TAG</span>: de 3 a 16 caracteres no nome e de 3 a 5 letras ou
          números na tag.
        </p>
        <div className="mt-6">
          <RiotIdSearch variant="hero" id="busca-invalida" />
        </div>
        <p className="mt-5">
          <Link href="/meta" className={`${linkClass} ${textTargetClass}`}>
            Ver a tier list
          </Link>
        </p>
      </section>
    </main>
  );
}
