// Esta função entrega apenas dados públicos do cliente Supabase.
// Nunca adicione SUPABASE_SERVICE_ROLE_KEY nesta resposta.
export default {
  async fetch(request) {
    if (request.method !== "GET") {
      return Response.json({ error: "Método não permitido." }, { status: 405 });
    }

    const url = process.env.SUPABASE_URL;
    const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;

    if (!url || !publicKey) {
      return Response.json(
        { error: "Configure SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY nas variáveis da Vercel." },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    return Response.json(
      { url, publicKey },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
};
