import type { Metadata } from "next";

/**
 * Título das páginas 404. As páginas que podem responder 404 também o devolvem no
 * `generateMetadata`: depois que a tela carrega, o título delas vale mais que o do not-found.
 */
export const NOT_FOUND_METADATA: Metadata = { title: "Página não encontrada | LoL Analytics BR" };
