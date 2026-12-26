import Link from "next/link";
import { connection } from "next/server";
import { isLiveGameEnabled } from "@/lib/live-game";
import { NavLinks, type NavItem } from "./nav-links";
import { RiotIdSearch } from "./riot-id-search";
import { containerClass, focusRing } from "./ui";

/**
 * Barra superior de todas as páginas: marca, navegação e busca por Riot ID. Fica presa ao topo a
 * partir de telas médias; no celular, rola com a página para não ocupar a tela.
 */
export async function SiteHeader() {
  // A barra lê o env do servidor (regiões do seletor e flag do "ao vivo"). Esperar a requisição
  // tira a 404 do prerender: o build não precisa de segredos e a lista vem do ambiente em execução.
  await connection();

  const items: NavItem[] = [{ href: "/meta", label: "Tier list" }];
  if (isLiveGameEnabled()) items.push({ href: "/ao-vivo", label: "Ao vivo" });

  return (
    <header className="border-b border-line bg-ink/85 backdrop-blur-md sm:sticky sm:top-0 sm:z-20">
      <div className={`${containerClass} flex flex-wrap items-center gap-x-4 sm:gap-x-6`}>
        <Link
          href="/"
          className={`group flex h-14 items-center gap-2 rounded-sm ${focusRing}`}
          translate="no"
        >
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-md bg-gold font-display text-sm font-bold text-ink"
          >
            LA
          </span>
          {/* Entre sm e bar fica só o selo, para a barra caber em uma linha com o campo útil. */}
          <span className="font-display text-lg font-semibold tracking-wide whitespace-nowrap text-parchment group-hover:text-gold-soft sm:max-bar:sr-only">
            LoL Analytics <span className="text-gold">BR</span>
          </span>
        </Link>

        <nav aria-label="Principal">
          <NavLinks items={items} />
        </nav>

        {/* No celular a busca fica embaixo das abas: o respiro separa o sublinhado do botão. */}
        <div className="w-full pt-2 pb-3 sm:ml-auto sm:w-auto sm:max-w-md sm:flex-1 sm:py-0">
          <RiotIdSearch variant="bar" id="busca-topo" />
        </div>
      </div>
    </header>
  );
}
