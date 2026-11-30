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

      if (url.pathname === "/api/me/role" && request.method === "GET") {
        const supabaseUrl = env.SUPABASE_URL;
        const secretKey = env.SUPABASE_SECRET_KEY;
        const authHeader = request.headers.get("authorization") || "";
        const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

        if (!supabaseUrl || !secretKey) {
          return json({
            ok: false,
            error: "Konfigurasi server Supabase belum lengkap.",
            diagnostics: { hasUrl: Boolean(supabaseUrl), hasSecret: Boolean(secretKey), hasAccessToken: Boolean(accessToken) },
          }, 503);
        }
        if (!accessToken) {
          return json({ ok: false, error: "Token sesi login tidak diterima. Silakan keluar lalu masuk kembali." }, 401);
        }

        try {
          const userResponse = await fetch(new URL("/auth/v1/user", supabaseUrl), {
            headers: { apikey: secretKey, authorization: "Bearer " + accessToken },
            signal: AbortSignal.timeout(8000),
          });
          if (!userResponse.ok) {
            return json({ ok: false, error: "Sesi login tidak valid atau sudah berakhir." }, 401);
          }
          const user = await userResponse.json();
          const query = new URL("/rest/v1/staff_roles", supabaseUrl);
          query.searchParams.set("select", "role,display_name");
          query.searchParams.set("user_id", "eq." + user.id);
          query.searchParams.set("is_active", "eq.true");
          query.searchParams.set("limit", "1");
          const roleResponse = await fetch(query, {
            headers: { apikey: secretKey, authorization: "Bearer " + accessToken },
            signal: AbortSignal.timeout(8000),
          });
          if (!roleResponse.ok) {
            return json({
              ok: false,
              error: "Pemeriksaan hak akses pengelola gagal (HTTP " + roleResponse.status + ").",
              upstreamStatus: roleResponse.status,
            }, 502);
          }
          const roles = await roleResponse.json();
          const staff = roles[0];
          if (!staff || !["owner", "admin"].includes(staff.role)) {
            return json({ ok: true, role: "member", displayName: user.user_metadata?.full_name || null });
          }
          return json({ ok: true, role: staff.role, displayName: staff.display_name || user.user_metadata?.full_name || null });
        } catch {
          return json({ ok: false, error: "Gagal memeriksa sesi dan hak akses." }, 502);
        }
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
