import { REGIONS } from "@lol/shared/regions";
import Form from "next/form";
import { getDefaultRegion, getServedRegions } from "@/lib/regions";
import { BarRegionSelect } from "./bar-region-select";
import { SearchSubmitButton } from "./search-submit-button";
import { fieldClass, primaryButtonClass } from "./ui";

/** Para onde a busca leva: o perfil ou a partida ao vivo do Riot ID. */
export type SearchDestination = "perfil" | "ao-vivo";

/**
 * Largura fixa: "Buscando…" não pode encolher o campo. No celular o texto de espera diminui para
 * caber na largura que o botão já tinha parado.
 */
const barButtonClass =
  "h-11 w-18 px-1 text-base whitespace-nowrap aria-busy:text-xs sm:h-9 sm:w-22 sm:text-sm sm:aria-busy:text-sm";

interface RiotIdSearchProps {
  /** `bar` cabe na barra superior; `hero` é a busca grande da home e da página ao vivo. */
  readonly variant: "bar" | "hero";
  readonly destination?: SearchDestination;
  /** Id único na página, para ligar rótulos e dica. */
  readonly id: string;
  /** Valor digitado, para a página de erro devolver o que a pessoa escreveu. */
  readonly defaultRiotId?: string;
  /** Região já escolhida. Se não estiver na lista servida, cai na primeira. */
  readonly defaultRegion?: string;
}

/**
 * Busca por Riot ID. Sem JavaScript é um formulário GET comum para /busca, e a página de busca
 * valida e redireciona. Com JavaScript a navegação fica no cliente, para o botão mostrar o estado.
 */
export function RiotIdSearch({
  variant,
  destination = "perfil",
  id,
  defaultRiotId,
  defaultRegion,
}: RiotIdSearchProps) {
  const hero = variant === "hero";
  const hintId = `${id}-dica`;
  const served = getServedRegions();
  const selected = served.find((regionId) => regionId === defaultRegion) ?? getDefaultRegion();

  return (
    <Form
      action="/busca"
      // Buscar /busca antes do envio gastaria o teto por visitante sem ninguém ter pedido.
      prefetch={false}
      role="search"
      // A barra está em toda página: o nome dela não pode repetir o da busca grande da mesma tela.
      aria-label={
        !hero
          ? "Busca rápida de invocador"
          : destination === "ao-vivo"
            ? "Buscar partida ao vivo"
            : "Buscar invocador"
      }
      className={hero ? "flex flex-col gap-3" : "flex w-full items-center gap-2"}
    >
      {destination === "ao-vivo" ? <input type="hidden" name="destino" value="ao-vivo" /> : null}

      <div className={hero ? "flex flex-col gap-3 sm:flex-row" : "flex w-full items-center gap-2"}>
        <label htmlFor={`${id}-riot-id`} className="sr-only">
          Riot ID
        </label>
        <input
          id={`${id}-riot-id`}
          name="riotId"
          // Na barra o campo é estreito: só o formato cabe. O rótulo continua dizendo "Riot ID".
          placeholder={hero ? "Riot ID, ex.: Nome#BR1…" : "Nome#BR1"}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint="search"
          spellCheck={false}
          required
          defaultValue={defaultRiotId}
          aria-describedby={hero ? hintId : undefined}
          // Hero: a linha é coluna abaixo de sm, e flex-1 (basis 0%) nesse eixo ignora o h-13.
          // Barra: 44px/16px no celular.
          className={`${fieldClass} min-w-0 ${hero ? "h-13 px-4 text-lg sm:flex-1" : "h-11 flex-1 px-3 text-base sm:h-9 sm:text-sm"}`}
        />

        <label id={`${id}-regiao-rotulo`} htmlFor={`${id}-regiao`} className="sr-only">
          Região
        </label>
        {hero ? (
          <select
            id={`${id}-regiao`}
            name="region"
            defaultValue={selected}
            className={`${fieldClass} h-13 px-3 text-base sm:w-44`}
          >
            {served.map((regionId) => (
              <option key={regionId} value={regionId}>
                {REGIONS[regionId].label}
              </option>
            ))}
          </select>
        ) : (
          <BarRegionSelect id={`${id}-regiao`} defaultRegion={selected} regions={served} />
        )}

        <SearchSubmitButton
          label={hero && destination === "ao-vivo" ? "Ver partida" : "Buscar"}
          className={`${primaryButtonClass} ${hero ? "h-13 px-7 text-base" : barButtonClass}`}
        />
      </div>

      {hero ? (
        <p id={hintId} className="text-sm text-mist">
          Use o Riot ID completo, com a tag depois do #.
        </p>
      ) : null}
    </Form>
  );
}
