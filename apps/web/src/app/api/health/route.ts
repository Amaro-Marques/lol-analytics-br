// Health check interno. Não expõe nenhum dado de configuração.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok", service: "web" });
}
