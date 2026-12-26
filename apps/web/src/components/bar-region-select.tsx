import { REGIONS, type RegionId } from "@lol/shared/regions";
import { fieldClass } from "./ui";

/**
 * Um select só, com o código (BR1) nas opções: a largura não cresce com "América do Norte".
 * A partir de bar, o código fica transparente e o nome da região selecionada aparece por cima.
 * `<option>` não troca de texto por breakpoint, e dois selects com o mesmo name iriam os dois no GET.
 */
export function BarRegionSelect({
  id,
  defaultRegion,
  regions,
}: {
  readonly id: string;
  readonly defaultRegion: string;
  /** Regiões que o site atende, na ordem de `INGEST_REGIONS`. */
  readonly regions: readonly RegionId[];
}) {
  const rules = regions
    .map(
      (regionId) =>
        `.region-field:has(option[value="${regionId}"]:checked) [data-region="${regionId}"]{display:flex}`,
    )
    .join("");

  return (
    <div className="region-field relative shrink-0">
      <style>{`@media (min-width:56.25rem){${rules}} .region-field option{color:var(--color-parchment);background:var(--color-raised)}`}</style>
      <select
        id={id}
        name="region"
        defaultValue={defaultRegion}
        aria-labelledby={`${id}-rotulo`}
        className={`${fieldClass} h-11 w-[5.25rem] px-2 text-base sm:h-9 sm:text-sm bar:w-44 bar:text-transparent`}
      >
        {regions.map((regionId) => (
          <option key={regionId} value={regionId}>
            {regionId.toUpperCase()}
          </option>
        ))}
      </select>
      {regions.map((regionId) => (
        <span
          key={regionId}
          aria-hidden="true"
          data-region={regionId}
          className="pointer-events-none absolute inset-y-0 right-6 left-0 hidden items-center truncate px-2 text-sm text-parchment"
        >
          {REGIONS[regionId].label}
        </span>
      ))}
    </div>
  );
}
