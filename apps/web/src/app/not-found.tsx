import Link from "next/link";
import { StatusPanel } from "@/components/status-panel";
import { linkClass, textTargetClass } from "@/components/ui";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";

export const metadata = NOT_FOUND_METADATA;

/** Campeão, invocador ou endereço que não existe. A busca continua na barra do topo. */
export default function NotFound() {
  return (
    <StatusPanel
      title="Página não encontrada"
      detail="Esse campeão, invocador ou endereço não existe. Confira o Riot ID na busca ou abra a tier list."
      extra={
        <p className="mt-5">
          <Link href="/meta" className={`${linkClass} ${textTargetClass}`}>
            Ver a tier list
          </Link>
        </p>
      }
    />
  );
}
