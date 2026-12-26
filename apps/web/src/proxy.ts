import { NextResponse, type NextRequest } from "next/server";
import { searchDestination } from "@/lib/search";

/**
 * Só a busca (decisão 044). Com a busca válida respondida aqui com 307, a navegação do formulário é
 * uma só até o perfil, e o botão continua em "Buscando…" até a tela mudar. Não vira lugar de
 * cabeçalho, login ou outra regra sem nova decisão, e não importa Riot, banco nem Redis.
 */
export function proxy(request: NextRequest) {
  const destination = searchDestination(request.nextUrl.searchParams);
  if (destination === null) return NextResponse.next();
  return NextResponse.redirect(new URL(destination, request.url), 307);
}

export const config = { matcher: "/busca" };
