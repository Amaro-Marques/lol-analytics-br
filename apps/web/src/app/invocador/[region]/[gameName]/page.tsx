import { notFound } from "next/navigation";

/**
 * Endereço sem a tag, comum quando alguém digita "Nome#TAG" na barra do navegador: o que vem
 * depois do # não chega ao servidor. Cai na 404 de invocador, que explica o formato.
 */
export default function MissingTagPage(): never {
  notFound();
}
