import { mainBaseClass, mainClass, pageTitleClass, panelClass } from "./ui";

function Pulse({ className }: { readonly className: string }) {
  return <div aria-hidden="true" className={`bg-raised motion-safe:animate-pulse ${className}`} />;
}

/** Lugar do perfil enquanto a Riot responde. O nome já está na URL, então aparece na hora. */
export function ProfilePageLoading({
  gameName,
  tagLine,
}: {
  readonly gameName: string;
  readonly tagLine: string;
}) {
  return (
    <main id="conteudo" aria-busy="true" className={`${mainBaseClass} gap-6`}>
      <p className="text-mist" role="status">
        Buscando o perfil…
      </p>
      <header className={`${panelClass} flex items-center gap-5 p-5`}>
        <Pulse className="size-20 shrink-0 rounded-2xl" />
        <h1
          className="font-display text-3xl font-semibold break-words text-parchment sm:text-4xl"
          translate="no"
        >
          {gameName}
          <span className="text-mist">#{tagLine}</span>
        </h1>
      </header>
      <div className="grid gap-6 lg:grid-cols-[21rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <Pulse className="h-36 rounded-xl" />
          <Pulse className="h-36 rounded-xl" />
        </div>
        <Pulse className="h-80 rounded-xl" />
      </div>
    </main>
  );
}

/** Lugar da tier list enquanto o banco responde. */
export function MetaPageLoading() {
  return (
    <main id="conteudo" aria-busy="true" className={`${mainClass} gap-6`}>
      <p className="text-mist" role="status">
        Carregando a tier list…
      </p>
      <h1 className={pageTitleClass}>Tier list</h1>
      <Pulse className="h-10 max-w-xl rounded-lg" />
      <Pulse className="h-96 rounded-xl" />
    </main>
  );
}

/** Lugar da página de campeão enquanto o banco e o Data Dragon respondem. */
export function ChampionPageLoading() {
  return (
    <main id="conteudo" aria-busy="true" className={`${mainBaseClass} gap-6`}>
      <p className="text-mist" role="status">
        Carregando o campeão…
      </p>
      <Pulse className="h-48 rounded-xl" />
      <Pulse className="h-28 rounded-xl" />
      <Pulse className="h-96 rounded-xl" />
    </main>
  );
}
