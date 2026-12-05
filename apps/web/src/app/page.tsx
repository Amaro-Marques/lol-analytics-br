import { ENABLED_REGION_IDS, REGIONS } from "@lol/shared/regions";

const fieldClass =
  "h-11 rounded-sm border border-line bg-panel px-3 text-parchment placeholder:text-mist " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold " +
  "disabled:cursor-not-allowed disabled:opacity-60";

export default function HomePage() {
  return (
    <>
      <header className="mx-auto w-full max-w-5xl px-6 pt-10 pb-8">
        <p className="font-display text-3xl text-gold" translate="no">
          LoL Analytics BR
        </p>
        <p className="mt-2 max-w-xl text-mist">
          Builds meta, tier list e partidas ao vivo para o elo Diamond+ no Brasil.
        </p>
      </header>

      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 pb-16"
      >
        <section aria-labelledby="busca" className="border-t border-line pt-8">
          <h1 id="busca" className="font-display text-2xl text-balance text-parchment">
            Buscar invocador
          </h1>

          <form
            className="mt-5 grid gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
            aria-describedby="busca-status"
          >
            <label className="flex flex-col gap-2 text-sm text-mist">
              Riot ID
              <input
                name="riotId"
                placeholder="Ex.: Nome#BR1…"
                autoComplete="off"
                disabled
                className={fieldClass}
              />
            </label>

            <label className="flex flex-col gap-2 text-sm text-mist">
              Região
              <select name="region" disabled className={fieldClass}>
                {ENABLED_REGION_IDS.map((id) => (
                  <option key={id} value={id}>
                    {REGIONS[id].label} ({id})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled
              className="h-11 rounded-sm bg-gold px-5 font-semibold text-ink enabled:hover:bg-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:opacity-50"
            >
              Buscar
            </button>
          </form>

          <p id="busca-status" className="mt-3 text-sm text-mist">
            A busca entra na Fase 5.
          </p>
        </section>

        <section aria-labelledby="meta" className="border-t border-line pt-8">
          <h2 id="meta" className="font-display text-2xl text-balance text-parchment">
            Meta atual
          </h2>

          <div className="mt-5 border border-dashed border-line p-6">
            <p className="text-parchment">Ainda não há partidas ingeridas.</p>
            <p className="mt-1 text-sm text-mist">
              A tier list chega na Fase 4, depois que a ingestão e a agregação estiverem prontas.
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
