import type { ReactNode } from "react";
import Link from "next/link";
import {
  DEFAULT_DIR,
  EMPTY_SEARCH_TITLE,
  emptySearchDetail,
  MAX_QUERY_LENGTH,
  searchResultText,
  sortDirectionOptions,
  sortStatusText,
  TIER_SORT_OPTIONS,
  type SortDir,
  type TierSort,
} from "@/lib/tier-list-params";
import { fieldClass, linkClass, primaryButtonClass, sectionTitleClass } from "./ui";

interface TierListControlsProps {
  /** Rota curta já resolvida (top, jg, mid, bot, sup), para os formulários não perderem a posição. */
  readonly lane: string;
  readonly roleLabel: string;
  readonly q: string;
  readonly sort: TierSort;
  readonly dir: SortDir;
  /** Linhas depois do filtro. Com busca e zero, o estado vazio substitui a tabela. */
  readonly resultCount: number;
  readonly clearHref: string;
  /** Abas de posição, entre os formulários e o status, para o Tab seguir busca → ordenar → abas. */
  readonly children?: ReactNode;
}

/** Campos ocultos que mantêm a ordenação fora do padrão. A direção padrão da coluna não vai na URL. */
function PreservedSortFields({ sort, dir }: { readonly sort: TierSort; readonly dir: SortDir }) {
  return (
    <>
      {sort === "piso" && dir === "desc" ? null : <input type="hidden" name="sort" value={sort} />}
      {dir === DEFAULT_DIR[sort] ? null : <input type="hidden" name="dir" value={dir} />}
    </>
  );
}

/**
 * Busca e ordenação da tier list. São formulários GET: funcionam sem JavaScript e o estado fica
 * na URL. O controle "Ordenar por" só aparece abaixo de lg, onde Escolha, Jogos e Piso somem.
 */
export function TierListControls({
  lane,
  roleLabel,
  q,
  sort,
  dir,
  resultCount,
  clearHref,
  children,
}: TierListControlsProps) {
  const status = sortStatusText(sort, dir);
  const showCount = q !== "" && resultCount > 0;

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <form
          method="get"
          action="/meta"
          role="search"
          aria-label="Buscar campeão na tier list"
          className="flex w-full items-center gap-2 sm:max-w-md"
        >
          <input type="hidden" name="lane" value={lane} />
          <PreservedSortFields sort={sort} dir={dir} />
          <label htmlFor="tier-busca" className="sr-only">
            Buscar campeão
          </label>
          <input
            id="tier-busca"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={MAX_QUERY_LENGTH}
            placeholder="Buscar campeão…"
            autoComplete="off"
            enterKeyHint="search"
            spellCheck={false}
            className={`${fieldClass} h-11 min-w-0 flex-1 sm:h-10 px-3 text-base sm:text-sm`}
          />
          <button
            type="submit"
            className={`${primaryButtonClass} h-11 shrink-0 px-4 sm:h-10 text-sm`}
          >
            Buscar
          </button>
        </form>

        <form method="get" action="/meta" className="flex flex-wrap items-end gap-2 lg:hidden">
          <input type="hidden" name="lane" value={lane} />
          {/* Sem JS o select de direção não muda junto com a coluna. O servidor compara com este valor. */}
          <input type="hidden" name="sortAtual" value={sort} />
          {q === "" ? null : <input type="hidden" name="q" value={q} />}
          <div className="flex min-w-40 flex-1 flex-col gap-1">
            <label htmlFor="tier-ordenar" className="text-xs font-medium text-mist">
              Ordenar por
            </label>
            <select
              id="tier-ordenar"
              name="sort"
              defaultValue={sort}
              className={`${fieldClass} h-11 px-2 text-sm sm:h-10`}
            >
              {TIER_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-36 flex-1 flex-col gap-1">
            <label htmlFor="tier-direcao" className="text-xs font-medium text-mist">
              Direção
            </label>
            <select
              id="tier-direcao"
              name="dir"
              defaultValue={dir}
              className={`${fieldClass} h-11 px-2 text-sm sm:h-10`}
            >
              {sortDirectionOptions(sort).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className={`${primaryButtonClass} h-11 shrink-0 px-4 sm:h-10 text-sm`}
          >
            Aplicar
          </button>
        </form>
      </div>

      {children}

      {showCount || status !== null ? (
        <div role="status" aria-live="polite" className="flex flex-col gap-1 text-sm text-mist">
          {showCount ? (
            <p>
              {searchResultText(resultCount, q, roleLabel)}
              <span aria-hidden="true"> · </span>
              <Link
                href={clearHref}
                scroll={false}
                className={`${linkClass} inline-flex min-h-11 items-center sm:min-h-10`}
              >
                Limpar busca
              </Link>
            </p>
          ) : null}
          {status !== null ? <p>{status}</p> : null}
        </div>
      ) : null}
    </>
  );
}

/** Estado vazio da busca, no lugar da tabela. O link volta à posição sem `q`, com a ordenação. */
export function TierListEmpty({
  roleLabel,
  q,
  clearHref,
}: {
  readonly roleLabel: string;
  readonly q: string;
  readonly clearHref: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-line p-6">
      <h2 className={sectionTitleClass}>{EMPTY_SEARCH_TITLE}</h2>
      <p className="mt-1 text-sm text-mist">{emptySearchDetail(roleLabel, q)}</p>
      <Link
        href={clearHref}
        scroll={false}
        className={`${linkClass} mt-3 inline-flex min-h-11 items-center sm:min-h-10`}
      >
        Limpar busca
      </Link>
    </div>
  );
}
