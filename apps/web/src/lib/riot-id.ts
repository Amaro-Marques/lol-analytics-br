/*
 * Leitura do Riot ID, sem dependências: o proxy de /busca usa este módulo, então ele não pode puxar
 * Riot, banco, Redis nem contador de visitante (decisão 044).
 */

export interface RiotIdParts {
  readonly gameName: string;
  readonly tagLine: string;
}

const GAME_NAME_PATTERN = /^.{3,16}$/u;
const TAG_LINE_PATTERN = /^[\p{L}\p{N}]{3,5}$/u;
/** Marcas invisíveis de direção que podem vir junto ao copiar um Riot ID. */
const DIRECTION_MARKS = /[\u2066-\u2069]/gu;
const FORBIDDEN_NAME_CHARS = /[\p{Cc}\p{Cs}\p{Co}\p{Cn}#/\\<>{}|%?&"=;]/u;
const NAME_HAS_LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;

/** Valida nome e tag (3 a 16 caracteres para o nome, 3 a 5 letras ou números para a tag). */
export function parseRiotId(gameName: string, tagLine: string): RiotIdParts | null {
  const name = gameName.replace(DIRECTION_MARKS, "").trim();
  const tag = tagLine.replace(DIRECTION_MARKS, "").trim();
  if (!GAME_NAME_PATTERN.test(name) || !TAG_LINE_PATTERN.test(tag)) return null;
  if (FORBIDDEN_NAME_CHARS.test(name) || !NAME_HAS_LETTER_OR_NUMBER.test(name)) return null;
  return { gameName: name, tagLine: tag };
}

/** Separa "Nome#TAG", como o usuário digita. Devolve null se não houver exatamente um "#". */
export function parseRiotIdInput(input: string): RiotIdParts | null {
  const hash = input.indexOf("#");
  if (hash < 0 || input.indexOf("#", hash + 1) >= 0) return null;
  return parseRiotId(input.slice(0, hash), input.slice(hash + 1));
}
