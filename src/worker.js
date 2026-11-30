const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": url.origin,
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "content-type, authorization",
            "access-control-max-age": "86400",
            "vary": "Origin",
          },
        });
      }

      if (url.pathname === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "ft-swebe-api", status: "ready" });
      }

      if (url.pathname === "/api/supabase-health" && request.method === "GET") {
        const supabaseUrl = env.SUPABASE_URL;
        const secretKey = env.SUPABASE_SECRET_KEY;

        if (!supabaseUrl || !secretKey) {
          return json({
            ok: false,
            service: "ft-swebe-supabase",
            error: "Konfigurasi Supabase belum lengkap.",
            hasUrl: Boolean(supabaseUrl),
            hasSecret: Boolean(secretKey),
          }, 503);
        }

        try {
          const response = await fetch(new URL("/auth/v1/health", supabaseUrl), {
            headers: { apikey: secretKey },
            signal: AbortSignal.timeout(8000),
          });
          return json({
            ok: response.ok,
            service: "ft-swebe-supabase",
            status: response.ok ? "connected" : "upstream_error",
            supabaseStatus: response.status,
          }, response.ok ? 200 : 502);
        } catch {
          return json({
            ok: false,
            service: "ft-swebe-supabase",
            error: "Tidak dapat menghubungi Supabase.",
          }, 502);
        }
      }

      return json({ ok: false, error: "API endpoint belum tersedia." }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
