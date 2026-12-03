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


      const staffContext = async () => {
        const supabaseUrl = env.SUPABASE_URL;
        const secretKey = env.SUPABASE_SECRET_KEY;
        const authHeader = request.headers.get("authorization") || "";
        const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
        if (!supabaseUrl || !secretKey || !accessToken) return { error: json({ ok:false, error:"Sesi atau konfigurasi server tidak tersedia." }, 401) };
        const userResponse = await fetch(new URL("/auth/v1/user", supabaseUrl), {
          headers: { apikey: secretKey, authorization: "Bearer " + accessToken },
          signal: AbortSignal.timeout(8000),
        });
        if (!userResponse.ok) return { error: json({ ok:false, error:"Sesi login tidak valid." }, 401) };
        const user = await userResponse.json();
        const roleUrl = new URL("/rest/v1/staff_roles", supabaseUrl);
        roleUrl.searchParams.set("select", "role,display_name");
        roleUrl.searchParams.set("user_id", "eq." + user.id);
        roleUrl.searchParams.set("is_active", "eq.true");
        roleUrl.searchParams.set("limit", "1");
        const roleResponse = await fetch(roleUrl, { headers: { apikey: secretKey, authorization: "Bearer " + accessToken }, signal: AbortSignal.timeout(8000) });
        if (!roleResponse.ok) return { error: json({ ok:false, error:"Gagal memeriksa peran pengelola." }, 502) };
        const rows = await roleResponse.json();
        if (!rows[0] || !["owner","admin"].includes(rows[0].role)) return { error: json({ ok:false, error:"Akses khusus Owner dan Admin." }, 403) };
        return { supabaseUrl, secretKey, accessToken, user, staff: rows[0] };
      };
      if (url.pathname === "/api/public/register" && request.method === "POST") {
        try {
          const supabaseUrl=env.SUPABASE_URL, secretKey=env.SUPABASE_SECRET_KEY;
          if(!supabaseUrl||!secretKey) return json({ok:false,error:"Server belum dikonfigurasi."},503);
          const body=await request.json();
          const sessionId=String(body.sessionId||"");
          const teamName=String(body.teamName||"").trim();
          const captainName=String(body.captainName||"").trim();
          const whatsapp=String(body.whatsapp||"").trim().replace(/[^0-9+]/g,"");
          if(!/^[0-9a-f-]{36}$/i.test(sessionId)||teamName.length<2||teamName.length>60||captainName.length<2||captainName.length>60||whatsapp.replace(/\D/g,"").length<9||whatsapp.length>20) return json({ok:false,error:"Lengkapi nama tim, nama kapten, dan nomor WhatsApp yang valid."},400);
          const headers={apikey:secretKey,authorization:"Bearer "+secretKey,"content-type":"application/json"};
          let userId=null;
          const authHeader=request.headers.get("authorization")||"";
          if(authHeader.startsWith("Bearer ")){
            const token=authHeader.slice(7);
            const ur=await fetch(new URL("/auth/v1/user",supabaseUrl),{headers:{apikey:secretKey,authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
            if(!ur.ok) return json({ok:false,error:"Sesi login tidak valid. Silakan login ulang atau daftar sebagai Guest."},401);
            const user=await ur.json(); userId=user.id;
          }
          const sq=new URL("/rest/v1/session_availability",supabaseUrl);
          sq.searchParams.set("select","id,display_status,reserved_teams,max_teams,category");
          sq.searchParams.set("id","eq."+sessionId); sq.searchParams.set("limit","1");
          const ss=await fetch(sq,{headers,signal:AbortSignal.timeout(8000)});
          if(!ss.ok) return json({ok:false,error:"Gagal memeriksa ketersediaan sesi."},502);
          const sessions=await ss.json(), selected=sessions[0];
          if(!selected) return json({ok:false,error:"Sesi tidak ditemukan."},404);
          if(selected.display_status!=="OPEN"||Number(selected.reserved_teams)>=Number(selected.max_teams)) return json({ok:false,error:"Sesi sudah ditutup atau slot telah penuh. Silakan pilih sesi lain."},409);
          const codeBytes=crypto.getRandomValues(new Uint8Array(9));
          const code=Array.from(codeBytes,b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
          const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));
          const guestHash=userId?null:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
          const teamRes=await fetch(new URL("/rest/v1/teams",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp,created_by:userId}),signal:AbortSignal.timeout(10000)});
          if(!teamRes.ok){const d=await teamRes.text();return json({ok:false,error:"Gagal menyimpan data tim: "+d.slice(0,300)},502);}
          const team=(await teamRes.json())[0];
          const registrationCode="SWB-"+code.slice(0,8);
          const regRes=await fetch(new URL("/rest/v1/registrations",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({registration_code:registrationCode,team_id:team.id,session_id:sessionId,user_id:userId,fee_amount:5000,status:"pending",guest_code_hash:guestHash,payment_expires_at:new Date(Date.now()+15*60*1000).toISOString()}),signal:AbortSignal.timeout(10000)});
          if(!regRes.ok){await fetch(new URL("/rest/v1/teams?id=eq."+team.id,supabaseUrl),{method:"DELETE",headers});const d=await regRes.text();return json({ok:false,error:"Gagal menyimpan pendaftaran: "+d.slice(0,300)},502);}
          const registration=(await regRes.json())[0];
          const payRes=await fetch(new URL("/rest/v1/payment_transactions",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({registration_id:registration.id,provider:"manual_qris",provider_reference:null,amount:5000,status:"pending"}),signal:AbortSignal.timeout(10000)});
          if(!payRes.ok){await fetch(new URL("/rest/v1/registrations?id=eq."+registration.id,supabaseUrl),{method:"DELETE",headers});await fetch(new URL("/rest/v1/teams?id=eq."+team.id,supabaseUrl),{method:"DELETE",headers});const d=await payRes.text();return json({ok:false,error:"Data pendaftaran tersimpan, tetapi transaksi pembayaran gagal dibuat: "+d.slice(0,300)},502);}
          return json({ok:true,registration:{id:registration.id,code:registrationCode,teamName,sessionId,fee:5000,status:"pending",member:!!userId,guestAccessCode:userId?null:code},message:"Pendaftaran berhasil dibuat. Pembayaran masih menunggu konfirmasi."},201);
        } catch(e) { return json({ok:false,error:"Terjadi kendala saat memproses pendaftaran: "+String(e?.message||e)},502); }
      }

      if (url.pathname === "/api/public/payments/create" && request.method === "POST") {
        try {
          const supabaseUrl = env.SUPABASE_URL;
          const secretKey = env.SUPABASE_SECRET_KEY;
          const swebePayApiKey = env.SWEBE_PAY_API_KEY;
          if (!supabaseUrl || !secretKey || !swebePayApiKey) {
            return json({ ok: false, error: "Konfigurasi SWEBE PAY belum lengkap." }, 503);
          }

          const body = await request.json();
          const registrationId = String(body.registrationId || "");
          const guestAccessCode = String(body.guestAccessCode || "").trim().toUpperCase();
          if (!/^[0-9a-f-]{36}$/i.test(registrationId)) {
            return json({ ok: false, error: "ID pendaftaran tidak valid." }, 400);
          }

          const headers = {
            apikey: secretKey,
            authorization: "Bearer " + secretKey,
            "content-type": "application/json",
          };

          let userId = null;
          const authHeader = request.headers.get("authorization") || "";
          if (authHeader.startsWith("Bearer ")) {
            const token = authHeader.slice(7);
            const userResponse = await fetch(new URL("/auth/v1/user", supabaseUrl), {
              headers: { apikey: secretKey, authorization: "Bearer " + token },
              signal: AbortSignal.timeout(8000),
            });
            if (!userResponse.ok) return json({ ok: false, error: "Sesi login tidak valid." }, 401);
            const user = await userResponse.json();
            userId = user.id;
          }

          const registrationUrl = new URL("/rest/v1/registrations", supabaseUrl);
          registrationUrl.searchParams.set("select", "id,registration_code,user_id,guest_code_hash,fee_amount,status,payment_expires_at");
          registrationUrl.searchParams.set("id", "eq." + registrationId);
          registrationUrl.searchParams.set("limit", "1");
          const registrationResponse = await fetch(registrationUrl, { headers, signal: AbortSignal.timeout(8000) });
          if (!registrationResponse.ok) return json({ ok: false, error: "Gagal memeriksa data pendaftaran." }, 502);
          const registration = (await registrationResponse.json())[0];
          if (!registration) return json({ ok: false, error: "Pendaftaran tidak ditemukan." }, 404);

          if (registration.user_id) {
            if (!userId || userId !== registration.user_id) {
              return json({ ok: false, error: "Pendaftaran ini hanya dapat diakses oleh akun Member pemiliknya." }, 403);
            }
          } else {
            if (!guestAccessCode || !registration.guest_code_hash) {
              return json({ ok: false, error: "Masukkan kode akses Guest untuk melanjutkan." }, 401);
            }
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(guestAccessCode));
            const suppliedHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
            if (suppliedHash !== registration.guest_code_hash) {
              return json({ ok: false, error: "Kode akses Guest tidak sesuai." }, 401);
            }
          }

          if (registration.status !== "pending") {
            return json({ ok: false, error: "Pendaftaran ini tidak lagi menunggu pembayaran." }, 409);
          }
          if (registration.payment_expires_at && new Date(registration.payment_expires_at).getTime() <= Date.now()) {
            return json({ ok: false, error: "Batas waktu pendaftaran telah berakhir. Silakan pilih sesi lain." }, 410);
          }

          const paymentUrl = new URL("/rest/v1/payment_transactions", supabaseUrl);
          paymentUrl.searchParams.set("select", "id,provider_reference,status");
          paymentUrl.searchParams.set("registration_id", "eq." + registration.id);
          paymentUrl.searchParams.set("limit", "1");
          const paymentResponse = await fetch(paymentUrl, { headers, signal: AbortSignal.timeout(8000) });
          if (!paymentResponse.ok) return json({ ok: false, error: "Gagal memeriksa transaksi pembayaran." }, 502);
          const transaction = (await paymentResponse.json())[0];
          if (!transaction) return json({ ok: false, error: "Data transaksi pendaftaran tidak ditemukan." }, 404);

          const gatewayResponse = await fetch(new URL("/functions/v1/create-payment", supabaseUrl), {
            method: "POST",
            headers: {
              authorization: "Bearer " + swebePayApiKey,
              "content-type": "application/json",
              "idempotency-key": "ft-swebe-registration-" + registration.id,
            },
            body: JSON.stringify({
              invoice: registration.registration_code,
              amount: Number(registration.fee_amount || 5000),
              description: "Pendaftaran FT SWEBE " + registration.registration_code,
            }),
            signal: AbortSignal.timeout(15000),
          });
          const gatewayPayload = await gatewayResponse.json().catch(() => ({}));
          if (!gatewayResponse.ok || !gatewayPayload.success || !gatewayPayload.data) {
            return json({
              ok: false,
              error: "SWEBE PAY belum berhasil membuat invoice.",
              gatewayError: gatewayPayload.error || "GATEWAY_REQUEST_FAILED",
            }, gatewayResponse.status >= 400 && gatewayResponse.status < 500 ? gatewayResponse.status : 502);
          }

          const gatewayPayment = gatewayPayload.data;
          if (!gatewayPayment.payment_id || gatewayPayment.invoice !== registration.registration_code) {
            return json({ ok: false, error: "Respons invoice SWEBE PAY tidak lengkap atau tidak cocok dengan pendaftaran." }, 502);
          }
          const updateUrl = new URL("/rest/v1/payment_transactions?id=eq." + transaction.id, supabaseUrl);
          const updateResponse = await fetch(updateUrl, {
            method: "PATCH",
            headers: { ...headers, Prefer: "return=minimal" },
            body: JSON.stringify({
              provider: "swebe_pay",
              provider_reference: gatewayPayment.payment_id,
              amount: Number(registration.fee_amount || 5000),
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (!updateResponse.ok) {
            return json({ ok: false, error: "Invoice SWEBE PAY berhasil dibuat, tetapi pencatatan transaksi FT SWEBE gagal. Silakan coba lagi." }, 502);
          }

          return json({
            ok: true,
            payment: {
              paymentId: gatewayPayment.payment_id,
              invoice: gatewayPayment.invoice,
              amount: gatewayPayment.amount,
              totalAmount: gatewayPayment.total_amount,
              currency: gatewayPayment.currency,
              status: gatewayPayment.status,
              expiresAt: gatewayPayment.expires_at,
              qrisReady: gatewayPayment.qris_ready === true,
              paymentUrl: gatewayPayment.payment_url || null,
            },
            message: "Invoice SWEBE PAY berhasil dibuat.",
          }, 201);
        } catch (error) {
          return json({ ok: false, error: "Gagal membuat invoice SWEBE PAY: " + String(error?.message || error) }, 502);
        }
      }

      const staffApi = url.pathname.startsWith("/api/owner/");
      if (staffApi) {
        try {
          const ctx = await staffContext();
          if (ctx.error) return ctx.error;
          const headers = { apikey: ctx.secretKey, authorization: "Bearer " + ctx.secretKey, "content-type": "application/json" };
          if (url.pathname === "/api/owner/overview" && request.method === "GET") {
            const base = new URL("/rest/v1/", ctx.supabaseUrl);
            const count = async (table, query = {}) => {
              const u = new URL(table, base);
              u.searchParams.set("select", "id");
              for (const [k,v] of Object.entries(query)) u.searchParams.set(k,v);
              const r = await fetch(u, { headers: { ...headers, Prefer:"count=exact", Range:"0-0" }, signal: AbortSignal.timeout(8000) });
              if (!r.ok) throw new Error("Gagal membaca " + table);
              const range = r.headers.get("content-range") || "*/0";
              return Number(range.split("/")[1]) || 0;
            };
            const [participants, activeSessions, paidPayments] = await Promise.all([
              count("registrations", { status:"in.(confirmed,pending)" }),
              count("sessions", { status:"eq.open" }),
              count("payment_transactions", { status:"eq.paid" })
            ]);
            const payUrl = new URL("/rest/v1/payment_transactions", ctx.supabaseUrl);
            payUrl.searchParams.set("select","amount");
            payUrl.searchParams.set("status","eq.paid");
            const payRes = await fetch(payUrl, { headers, signal: AbortSignal.timeout(8000) });
            if (!payRes.ok) throw new Error("Gagal membaca pemasukan");
            const payments = await payRes.json();
            const auditUrl = new URL("/rest/v1/audit_logs", ctx.supabaseUrl);
            auditUrl.searchParams.set("select","id,action,target_type,created_at");
            auditUrl.searchParams.set("order","created_at.desc");
            auditUrl.searchParams.set("limit","6");
            const auditRes = await fetch(auditUrl, { headers, signal: AbortSignal.timeout(8000) });
            const activity = auditRes.ok ? await auditRes.json() : [];
            return json({ ok:true, stats:{ participants, activeSessions, paidPayments, revenue:payments.reduce((sum,p)=>sum+Number(p.amount||0),0) }, activity });
          }
          if (url.pathname === "/api/owner/admins" && request.method === "GET") {
            if (ctx.staff.role !== "owner") return json({ok:false,error:"Hanya Owner yang dapat mengelola Admin."},403);
            const q = new URL("/rest/v1/staff_roles",ctx.supabaseUrl);
            q.searchParams.set("select","user_id,role,display_name,is_active");
            q.searchParams.set("role","eq.admin");
            q.searchParams.set("order","display_name.asc");
            const r = await fetch(q,{headers,signal:AbortSignal.timeout(8000)});
            if (!r.ok) { const detail=await r.text(); return json({ok:false,error:"Gagal mengambil daftar Admin: "+detail.slice(0,500)},502); }
            return json({ok:true,admins:await r.json()});
          }
          if (url.pathname === "/api/owner/admins" && request.method === "POST") {
            if (ctx.staff.role !== "owner") return json({ok:false,error:"Hanya Owner yang dapat menambah Admin."},403);
            const body=await request.json();
            const email=String(body.email||"").trim().toLowerCase();
            const password=String(body.password||"");
            const displayName=String(body.displayName||"").trim();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length<8 || !displayName) return json({ok:false,error:"Nama, email valid, dan password minimal 8 karakter wajib diisi."},400);
            const create=await fetch(new URL("/auth/v1/admin/users",ctx.supabaseUrl),{method:"POST",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({email,password,email_confirm:true,user_metadata:{full_name:displayName}}),signal:AbortSignal.timeout(10000)});
            const created=await create.json();
            if (!create.ok) return json({ok:false,error:created.msg||created.message||created.error_description||"Gagal membuat akun Admin."},400);
            const insert=await fetch(new URL("/rest/v1/staff_roles",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({user_id:created.id,role:"admin",display_name:displayName,is_active:true}),signal:AbortSignal.timeout(10000)});
            if (!insert.ok) { const detail=await insert.text(); return json({ok:false,error:"Akun Auth dibuat tetapi pencatatan role gagal. Hubungi pengelola database. "+detail.slice(0,400)},502); }
            return json({ok:true,message:"Akun Admin berhasil dibuat."});
          }
          if (url.pathname === "/api/owner/admins" && request.method === "PATCH") {
            if (ctx.staff.role !== "owner") return json({ok:false,error:"Hanya Owner yang dapat mengubah Admin."},403);
            const body=await request.json();
            if (!body.userId || typeof body.isActive!=="boolean" || body.userId===ctx.user.id) return json({ok:false,error:"Data Admin tidak valid atau tidak boleh menonaktifkan akun sendiri."},400);
            const q=new URL("/rest/v1/staff_roles",ctx.supabaseUrl);
            q.searchParams.set("user_id","eq."+body.userId);
            q.searchParams.set("role","eq.admin");
            const r=await fetch(q,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({is_active:body.isActive}),signal:AbortSignal.timeout(8000)});
            if (!r.ok) { const detail=await r.text(); return json({ok:false,error:"Gagal mengubah status Admin: "+detail.slice(0,500)},502); }
            const rows=await r.json();
            if (!rows.length) return json({ok:false,error:"Admin tidak ditemukan."},404);
            return json({ok:true});
          }
          if (url.pathname === "/api/owner/whatsapp" && request.method === "GET") {
            const sessionUrl=new URL("/rest/v1/sessions",ctx.supabaseUrl);
            sessionUrl.searchParams.set("select","id,session_name,operational_date,starts_at,max_teams");
            sessionUrl.searchParams.set("order","operational_date.desc,starts_at.asc");
            sessionUrl.searchParams.set("limit","100");
            const detailUrl=new URL("/rest/v1/session_private_details",ctx.supabaseUrl);
            detailUrl.searchParams.set("select","session_id,whatsapp_group_url,updated_at");
            const [sr,dr]=await Promise.all([fetch(sessionUrl,{headers,signal:AbortSignal.timeout(8000)}),fetch(detailUrl,{headers,signal:AbortSignal.timeout(8000)})]);
            if(!sr.ok) return json({ok:false,error:"Gagal memuat daftar sesi."},502);
            if(!dr.ok) return json({ok:false,error:"Gagal membaca link WhatsApp dari database."},502);
            const sessions=await sr.json(), details=await dr.json();
            const byId=Object.fromEntries(details.map(d=>[d.session_id,d]));
            return json({ok:true,sessions:sessions.map(s=>({...s,whatsapp_group_url:byId[s.id]?.whatsapp_group_url||"",whatsapp_updated_at:byId[s.id]?.updated_at||null}))});
          }
          if (url.pathname === "/api/owner/whatsapp" && request.method === "PUT") {
            const body=await request.json();
            const sessionId=String(body.sessionId||"");
            const link=String(body.link||"").trim();
            if(!/^[0-9a-f-]{36}$/i.test(sessionId)) return json({ok:false,error:"Sesi tidak valid."},400);
            if(link && (!/^https:\/\/(chat\.)?whatsapp\.com\//i.test(link) || link.length>500)) return json({ok:false,error:"Masukkan link undangan WhatsApp yang valid (https://chat.whatsapp.com/...)."},400);
            const sessionCheck=new URL("/rest/v1/sessions",ctx.supabaseUrl);
            sessionCheck.searchParams.set("select","id");
            sessionCheck.searchParams.set("id","eq."+sessionId);
            sessionCheck.searchParams.set("limit","1");
            const check=await fetch(sessionCheck,{headers,signal:AbortSignal.timeout(8000)});
            if(!check.ok || !(await check.json()).length) return json({ok:false,error:"Sesi tidak ditemukan."},404);
            const saveUrl=new URL("/rest/v1/session_private_details?on_conflict=session_id",ctx.supabaseUrl);
            const save=await fetch(saveUrl,{method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({session_id:sessionId,whatsapp_group_url:link||null,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(10000)});
            if(!save.ok){const detail=await save.text();return json({ok:false,error:"Gagal menyimpan link WhatsApp: "+detail.slice(0,400)},502);}
            return json({ok:true,message:link?"Link WhatsApp berhasil disimpan.":"Link WhatsApp berhasil dihapus."});
          }
          if (url.pathname === "/api/owner/sessions" && request.method === "GET") {
            const q = new URL("/rest/v1/session_availability", ctx.supabaseUrl);
            q.searchParams.set("select","id,category,session_name,operational_date,starts_at,registration_opens_at,registration_closes_at,max_teams,registration_mode,reserved_teams,available_slots,display_status");
            const dateParts = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
            const part = (type) => dateParts.find(x=>x.type===type)?.value;
            const operational = new Date(Date.UTC(Number(part("year")),Number(part("month"))-1,Number(part("day"))));
            if (Number(part("hour")) < 6) operational.setUTCDate(operational.getUTCDate()-1);
            q.searchParams.set("operational_date","eq."+operational.toISOString().slice(0,10));
            q.searchParams.set("order","starts_at.asc");
            q.searchParams.set("limit","100");
            const r = await fetch(q, { headers, signal: AbortSignal.timeout(8000) });
            if (!r.ok) { const detail = await r.text(); return json({ok:false,error:"Gagal mengambil jadwal sesi.",upstreamStatus:r.status,details:detail.slice(0,700)},502); }
            return json({ok:true,sessions:await r.json()});
          }
          if (url.pathname === "/api/owner/session-mode" && request.method === "POST") {
            const body = await request.json();
            if (!body.sessionId || !["auto","open","closed"].includes(body.mode)) return json({ok:false,error:"Data sesi atau mode tidak valid."},400);
            const updateUrl = new URL("/rest/v1/sessions",ctx.supabaseUrl);
            updateUrl.searchParams.set("id","eq." + body.sessionId);
            const r = await fetch(updateUrl, { method:"PATCH", headers:{...headers,Prefer:"return=representation"}, body:JSON.stringify({registration_mode:body.mode}), signal:AbortSignal.timeout(8000) });
            if (!r.ok) { const detail = await r.text(); return json({ok:false,error:"Gagal mengubah mode sesi (HTTP " + r.status + "): " + detail.slice(0,900),upstreamStatus:r.status},502); }
            const updated = await r.json();
            if (!Array.isArray(updated) || updated.length !== 1) return json({ok:false,error:"Sesi tidak ditemukan atau tidak berhasil diperbarui."},404);
            return json({ok:true,session:updated[0]});
          }
          if (url.pathname === "/api/owner/generate-sessions" && request.method === "POST") {
            const body = await request.json();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(body.operationalDate || "")) return json({ok:false,error:"Tanggal operasional tidak valid."},400);
            const existingUrl = new URL("/rest/v1/sessions",ctx.supabaseUrl);
            existingUrl.searchParams.set("select","id");
            existingUrl.searchParams.set("operational_date","eq."+body.operationalDate);
            existingUrl.searchParams.set("limit","1");
            const existingResponse = await fetch(existingUrl,{headers,signal:AbortSignal.timeout(8000)});
            if (!existingResponse.ok) return json({ok:false,error:"Tidak dapat memeriksa jadwal yang sudah ada."},502);
            const existingRows = await existingResponse.json();
            if (existingRows.length) return json({ok:true,created:0,alreadyExists:true,message:"Jadwal untuk tanggal ini sudah pernah dibuat. Tidak ada sesi duplikat yang ditambahkan."});
            const r = await fetch(new URL("/rest/v1/rpc/generate_daily_sessions",ctx.supabaseUrl), { method:"POST", headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.accessToken,"content-type":"application/json"}, body:JSON.stringify({p_operational_date:body.operationalDate}), signal:AbortSignal.timeout(12000) });
            if (!r.ok) { const detail = await r.text(); return json({ok:false,error:"Gagal membuat sesi harian (HTTP " + r.status + "): " + detail.slice(0,900),upstreamStatus:r.status},502); }
            return json({ok:true,created:await r.json()});
          }
          return json({ok:false,error:"Endpoint pengelola tidak ditemukan."},404);
        } catch (error) {
          return json({ok:false,error:error?.message || "Terjadi kesalahan server."},502);
        }
      }

      if (url.pathname === "/api/public/sessions" && request.method === "GET") {
        const supabaseUrl = env.SUPABASE_URL;
        const secretKey = env.SUPABASE_SECRET_KEY;
        if (!supabaseUrl || !secretKey) return json({ok:false,error:"Konfigurasi server belum lengkap."},503);
        try {
          const q = new URL("/rest/v1/session_availability",supabaseUrl);
          q.searchParams.set("select","id,category,session_name,operational_date,starts_at,max_teams,reserved_teams,available_slots,display_status");
          const dateParts = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
          const part = (type) => dateParts.find(x=>x.type===type)?.value;
          const operational = new Date(Date.UTC(Number(part("year")),Number(part("month"))-1,Number(part("day"))));
          if (Number(part("hour")) < 6) operational.setUTCDate(operational.getUTCDate()-1);
          const operationalDate = operational.toISOString().slice(0,10);
          q.searchParams.set("operational_date","eq."+operationalDate);
          q.searchParams.set("order","starts_at.asc");
          q.searchParams.set("limit","100");
          const response = await fetch(q,{headers:{apikey:secretKey,authorization:"Bearer "+secretKey},signal:AbortSignal.timeout(8000)});
          if (!response.ok) return json({ok:false,error:"Gagal memuat jadwal sesi."},502);
          return json({ok:true,sessions:await response.json()});
        } catch {
          return json({ok:false,error:"Tidak dapat memuat jadwal sesi."},502);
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
