export async function respostaMidia(resposta: Response, apenasPng = false) {
  const tipo = resposta.headers.get("content-type");
  if (!resposta.ok || !resposta.body || (tipo !== "image/png" && (apenasPng || tipo !== "image/webp"))) {
    await resposta.body?.cancel();
    return null;
  }
  return new Response(resposta.body, { headers: {
    "Content-Type": tipo, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
  } });
}
