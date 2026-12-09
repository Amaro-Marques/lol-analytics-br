import { appIconResponse } from "@/components/app-icon";

/** Navegadores pedem /favicon.ico mesmo quando o <head> aponta para /icon. */
export function GET(): Response {
  return appIconResponse();
}
