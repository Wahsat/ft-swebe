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


    // DANA QRIS Acquirer Finish Notify webhook.
    // DANA's signature is verified before any payment data is trusted.
    if (url.pathname === "/v1.0/debit/notify" && request.method === "POST") {
      const response = (body, status = 200) => new Response(JSON.stringify(body), {
        status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-timestamp": new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().replace(/\\.\\d{3}Z$/, "+07:00"),
        },
      });
      try {
        const supabaseUrl = env.SUPABASE_URL;
        const serviceKey = env.SUPABASE_SECRET_KEY;
        const danaPublicKey = env.DANA_PUBLIC_KEY;
        const expectedPartnerId = env.DANA_CLIENT_ID;
        const expectedMerchantId = env.DANA_MERCHANT_ID;
        if (!supabaseUrl || !serviceKey || !danaPublicKey || !expectedPartnerId || !expectedMerchantId) {
          return response({ responseCode: "5005601", responseMessage: "Webhook configuration is incomplete" }, 503);
        }

        const rawBody = await request.text();
        if (!rawBody || rawBody.length > 64_000) {
          return response({ responseCode: "4005602", responseMessage: "Invalid request body" }, 400);
        }

        const signature = request.headers.get("x-signature") || "";
        const timestamp = request.headers.get("x-timestamp") || "";
        const partnerId = request.headers.get("x-partner-id") || "";
        if (!signature || !timestamp || partnerId !== expectedPartnerId) {
          return response({ responseCode: "4015601", responseMessage: "Invalid webhook headers" }, 401);
        }

        const pemBody = danaPublicKey.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, "");
        const publicKeyBytes = Uint8Array.from(atob(pemBody), c => c.charCodeAt(0));
        const publicKey = await crypto.subtle.importKey(
          "spki",
          publicKeyBytes,
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["verify"]
        );

        let payload;
        try { payload = JSON.parse(rawBody); }
        catch { return response({ responseCode: "4005602", responseMessage: "Invalid JSON" }, 400); }

        // DANA SNAP signature: METHOD:PATH:lowercase(SHA256(minified body)):TIMESTAMP
        const minifiedBody = JSON.stringify(payload);
        const bodyHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(minifiedBody));
        const bodyHashHex = Array.from(new Uint8Array(bodyHash), b => b.toString(16).padStart(2, "0")).join("");
        const stringToVerify = "POST:/v1.0/debit/notify:" + bodyHashHex + ":" + timestamp;
        const signatureBytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
        const verified = await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5",
          publicKey,
          signatureBytes,
          new TextEncoder().encode(stringToVerify)
        );
        if (!verified) {
          return response({ responseCode: "4015601", responseMessage: "Signature verification failed" }, 401);
        }

        if (String(payload.merchantId || "") !== expectedMerchantId) {
          return response({ responseCode: "4015601", responseMessage: "Merchant ID mismatch" }, 401);
        }
        const partnerReference = String(payload.originalPartnerReferenceNo || "");
        const amountValue = String(payload.amount?.value || "");
        const currency = String(payload.amount?.currency || "");
        const transactionStatus = String(payload.latestTransactionStatus || "");
        if (!partnerReference || partnerReference.length > 25 || currency !== "IDR" || !/^\\d+(\\.\\d{1,2})?$/.test(amountValue)) {
          return response({ responseCode: "4005602", responseMessage: "Invalid transaction fields" }, 400);
        }

        // Only successful DANA notifications can confirm a registration.
        // Expiry/cancellation events are acknowledged but never marked as paid.
        if (transactionStatus !== "00") {
          return response({ responseCode: "2005600", responseMessage: "Notification acknowledged" });
        }

        const paymentUrl = new URL("/rest/v1/payment_transactions", supabaseUrl);
        paymentUrl.searchParams.set("select", "id,registration_id,amount,status,provider");
        paymentUrl.searchParams.set("provider", "eq.dana");
        paymentUrl.searchParams.set("provider_reference", "eq." + partnerReference);
        paymentUrl.searchParams.set("limit", "2");
        const authHeaders = { apikey: serviceKey, authorization: "Bearer " + serviceKey, "content-type": "application/json" };
        const paymentResponse = await fetch(paymentUrl, { headers: authHeaders, signal: AbortSignal.timeout(7000) });
        if (!paymentResponse.ok) {
          return response({ responseCode: "5005601", responseMessage: "Unable to retrieve payment record" }, 503);
        }
        const payments = await paymentResponse.json();
        if (payments.length !== 1) {
          return response({ responseCode: "5005601", responseMessage: "Payment reference not found or ambiguous" }, 503);
        }

        const payment = payments[0];
        if (Number(payment.amount) !== Number(amountValue)) {
          return response({ responseCode: "4005602", responseMessage: "Payment amount mismatch" }, 400);
        }

        if (payment.status !== "paid") {
          const updatePaymentUrl = new URL("/rest/v1/payment_transactions", supabaseUrl);
          updatePaymentUrl.searchParams.set("id", "eq." + payment.id);
          updatePaymentUrl.searchParams.set("status", "eq.pending");
          const updatePayment = await fetch(updatePaymentUrl, {
            method: "PATCH",
            headers: { ...authHeaders, Prefer: "return=representation" },
            body: JSON.stringify({ status: "paid" }),
            signal: AbortSignal.timeout(7000),
          });
          if (!updatePayment.ok) {
            return response({ responseCode: "5005601", responseMessage: "Unable to update payment" }, 503);
          }
        }

        // Idempotent retry: always ensure the linked registration is confirmed.
        const registrationUrl = new URL("/rest/v1/registrations", supabaseUrl);
        registrationUrl.searchParams.set("id", "eq." + payment.registration_id);
        const registrationUpdate = await fetch(registrationUrl, {
          method: "PATCH",
          headers: { ...authHeaders, Prefer: "return=representation" },
          body: JSON.stringify({ status: "confirmed" }),
          signal: AbortSignal.timeout(7000),
        });
        if (!registrationUpdate.ok) {
          return response({ responseCode: "5005601", responseMessage: "Unable to confirm registration" }, 503);
        }
        return response({ responseCode: "2005600", responseMessage: "Successful" });
      } catch {
        return new Response(JSON.stringify({ responseCode: "5005601", responseMessage: "Internal server error" }), {
          status: 503,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
        });
      }
    }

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

      if (url.pathname === "/api/public/payments/dana/create" && request.method === "POST") {
        try {
          const supabaseUrl=env.SUPABASE_URL, serviceKey=env.SUPABASE_SECRET_KEY;
          const apiBase=env.DANA_API_BASE||"https://api.sandbox.dana.id";
          const merchantId=env.DANA_MERCHANT_ID, partnerId=env.DANA_CLIENT_ID;
          const externalStoreId=env.DANA_STORE_ID||"11a6ddd3";
          const channelId=env.DANA_CHANNEL_ID;
          const mcc=env.DANA_MCC, privateKeyPem=env.DANA_PRIVATE_KEY;
          if(!supabaseUrl||!serviceKey||!merchantId||!partnerId||!channelId||!privateKeyPem||!mcc)
            return json({ok:false,error:"Konfigurasi Hosted Checkout Sandbox belum lengkap. Diperlukan DANA_MERCHANT_ID, DANA_CLIENT_ID, DANA_CHANNEL_ID, DANA_PRIVATE_KEY, dan DANA_MCC di Cloudflare Preview Secrets. MCC tidak boleh diisi dengan kode contoh."},503);
          const body=await request.json();
          const registrationId=String(body.registrationId||""), guestAccessCode=String(body.guestAccessCode||"");
          if(!/^[0-9a-f-]{36}$/i.test(registrationId)) return json({ok:false,error:"ID pendaftaran tidak valid."},400);
          const authHeaders={apikey:serviceKey,authorization:"Bearer "+serviceKey,"content-type":"application/json"};
          const ru=new URL("/rest/v1/registrations",supabaseUrl);
          ru.searchParams.set("select","id,user_id,guest_code_hash,fee_amount,status,payment_expires_at");
          ru.searchParams.set("id","eq."+registrationId);ru.searchParams.set("limit","1");
          const rr=await fetch(ru,{headers:authHeaders,signal:AbortSignal.timeout(8000)});
          if(!rr.ok)return json({ok:false,error:"Gagal memeriksa data pendaftaran."},502);
          const reg=(await rr.json())[0];
          if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
          if(reg.status!=="pending")return json({ok:false,error:"Pendaftaran ini tidak lagi menunggu pembayaran."},409);
          if(reg.payment_expires_at&&Date.parse(reg.payment_expires_at)<=Date.now())return json({ok:false,error:"Batas waktu pembayaran sudah berakhir. Silakan daftar ulang."},410);
          if(reg.user_id){
            const ah=request.headers.get("authorization")||"",token=ah.startsWith("Bearer ")?ah.slice(7):"";
            if(!token)return json({ok:false,error:"Silakan login untuk melanjutkan pembayaran."},401);
            const ur=await fetch(new URL("/auth/v1/user",supabaseUrl),{headers:{apikey:serviceKey,authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
            if(!ur.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
            if((await ur.json()).id!==reg.user_id)return json({ok:false,error:"Pendaftaran ini bukan milik akun yang sedang login."},403);
          }else{
            if(!guestAccessCode||!reg.guest_code_hash)return json({ok:false,error:"Kode akses pendaftaran diperlukan."},401);
            const dg=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(guestAccessCode));
            const hash=Array.from(new Uint8Array(dg),b=>b.toString(16).padStart(2,"0")).join("");
            if(hash!==reg.guest_code_hash)return json({ok:false,error:"Kode akses pendaftaran salah."},403);
          }
          const amount=Number(reg.fee_amount);
          if(!Number.isSafeInteger(amount)||amount!==5000)return json({ok:false,error:"Nominal pendaftaran tidak sesuai konfigurasi FT 5K."},409);
          const pu=new URL("/rest/v1/payment_transactions",supabaseUrl);
          pu.searchParams.set("select","id,provider,provider_reference,amount,status");pu.searchParams.set("registration_id","eq."+registrationId);pu.searchParams.set("limit","2");
          const pr=await fetch(pu,{headers:authHeaders,signal:AbortSignal.timeout(8000)});
          if(!pr.ok)return json({ok:false,error:"Gagal memeriksa tagihan pembayaran."},502);
          const rows=await pr.json();if(rows.length!==1)return json({ok:false,error:"Tagihan pembayaran tidak ditemukan atau tidak unik."},409);
          const payment=rows[0];
          if(Number(payment.amount)!==amount)return json({ok:false,error:"Nominal tagihan tidak cocok."},409);
          if(payment.status==="paid")return json({ok:false,error:"Tagihan ini sudah dibayar."},409);
          if(payment.provider&&payment.provider!=="manual_qris"&&payment.provider!=="dana")return json({ok:false,error:"Tagihan sudah menggunakan provider pembayaran lain."},409);
          const partnerReferenceNo=payment.provider_reference||("SWB"+Array.from(crypto.getRandomValues(new Uint8Array(11)),b=>b.toString(16).padStart(2,"0")).join("").slice(0,22));
          if(partnerReferenceNo.length>25)return json({ok:false,error:"Referensi transaksi terlalu panjang."},500);
          if(payment.provider!=="dana"||!payment.provider_reference){
            const uu=new URL("/rest/v1/payment_transactions",supabaseUrl);uu.searchParams.set("id","eq."+payment.id);uu.searchParams.set("status","eq.pending");
            const up=await fetch(uu,{method:"PATCH",headers:{...authHeaders,Prefer:"return=representation"},body:JSON.stringify({provider:"dana",provider_reference:partnerReferenceNo}),signal:AbortSignal.timeout(8000)});
            if(!up.ok||!(await up.json()).length)return json({ok:false,error:"Gagal menyiapkan referensi tagihan DANA."},409);
          }
          const jakarta=d=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(d).replace(" ","T")+"+07:00";
          const expiry=new Date(Math.min(Date.now()+15*60*1000,reg.payment_expires_at?Date.parse(reg.payment_expires_at):Date.now()+15*60*1000));
          const timestamp=jakarta(new Date()),validUpTo=jakarta(expiry),externalId=crypto.randomUUID().replace(/-/g,"");
          const origin=url.origin,endpointPath="/payment-gateway/v1.0/debit/payment-host-to-host.htm";
          const danaBody={
            partnerReferenceNo,merchantId,amount:{value:amount.toFixed(2),currency:"IDR"},externalStoreId,validUpTo,
            urlParams:[
              {url:origin+"/v1.0/debit/notify",type:"NOTIFICATION",isDeeplink:"N"},
              {url:origin+"/?payment=return&registrationId="+encodeURIComponent(registrationId),type:"PAY_RETURN",isDeeplink:"N"}
            ],
            additionalInfo:{mcc,envInfo:{sourcePlatform:"IPG",terminalType:"WEB",orderTerminalType:"WEB",websiteLanguage:"id"},order:{orderTitle:"Pendaftaran FT SWEBE 5K",scenario:"REDIRECT"}}
          };
          const bodyText=JSON.stringify(danaBody),pem=privateKeyPem.replace(/\\n/g,"\n");
          const pemBody=pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
          const keyBytes=Uint8Array.from(atob(pemBody),c=>c.charCodeAt(0));
          const signingKey=await crypto.subtle.importKey("pkcs8",keyBytes,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
          const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(bodyText));
          const bodyHash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
          const toSign="POST:"+endpointPath+":"+bodyHash+":"+timestamp;
          const signed=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",signingKey,new TextEncoder().encode(toSign));
          const signature=btoa(String.fromCharCode(...new Uint8Array(signed)));
          const danaResponse=await fetch(new URL(endpointPath,apiBase),{method:"POST",headers:{"content-type":"application/json","x-timestamp":timestamp,"x-signature":signature,"x-partner-id":partnerId,"x-external-id":externalId,"channel-id":channelId,origin},body:bodyText,signal:AbortSignal.timeout(12000)});
          const danaResult=await danaResponse.json().catch(()=>({}));
          if(!danaResponse.ok||danaResult.responseCode!=="2005400"||!danaResult.webRedirectUrl)
            return json({ok:false,error:"DANA belum berhasil membuat sesi Hosted Checkout.",danaCode:danaResult.responseCode||null,danaMessage:danaResult.responseMessage||"Respons DANA tidak memuat webRedirectUrl."},502);
          return json({ok:true,provider:"dana",registrationId,partnerReferenceNo,amount,currency:"IDR",webRedirectUrl:danaResult.webRedirectUrl,expiresAt:expiry.toISOString(),status:"pending"});
        }catch(error){return json({ok:false,error:"Gagal membuat transaksi Hosted Checkout DANA: "+String(error?.message||"Kesalahan server")},502);}
      }

      if (url.pathname === "/api/public/payments/dana/status" && request.method === "POST") {
        try{
          const supabaseUrl=env.SUPABASE_URL,serviceKey=env.SUPABASE_SECRET_KEY;
          if(!supabaseUrl||!serviceKey)return json({ok:false,error:"Konfigurasi server belum lengkap."},503);
          const body=await request.json(),registrationId=String(body.registrationId||""),guestAccessCode=String(body.guestAccessCode||"");
          if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"ID pendaftaran tidak valid."},400);
          const headers={apikey:serviceKey,authorization:"Bearer "+serviceKey,"content-type":"application/json"};
          const ru=new URL("/rest/v1/registrations",supabaseUrl);ru.searchParams.set("select","id,user_id,guest_code_hash,status,session_id");ru.searchParams.set("id","eq."+registrationId);ru.searchParams.set("limit","1");
          const rr=await fetch(ru,{headers,signal:AbortSignal.timeout(8000)});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa status pendaftaran."},502);
          const reg=(await rr.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
          if(reg.user_id){
            const ah=request.headers.get("authorization")||"",token=ah.startsWith("Bearer ")?ah.slice(7):"";
            if(!token)return json({ok:false,error:"Silakan login untuk memeriksa pembayaran."},401);
            const ur=await fetch(new URL("/auth/v1/user",supabaseUrl),{headers:{apikey:serviceKey,authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
            if(!ur.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
            if((await ur.json()).id!==reg.user_id)return json({ok:false,error:"Akses pendaftaran ditolak."},403);
          }else{
            if(!guestAccessCode||!reg.guest_code_hash)return json({ok:false,error:"Kode akses Guest diperlukan."},401);
            const dg=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(guestAccessCode));
            const hash=Array.from(new Uint8Array(dg),b=>b.toString(16).padStart(2,"0")).join("");
            if(hash!==reg.guest_code_hash)return json({ok:false,error:"Kode akses Guest salah."},403);
          }
          const pu=new URL("/rest/v1/payment_transactions",supabaseUrl);pu.searchParams.set("select","status,amount");pu.searchParams.set("registration_id","eq."+registrationId);pu.searchParams.set("provider","eq.dana");pu.searchParams.set("limit","1");
          const pr=await fetch(pu,{headers,signal:AbortSignal.timeout(8000)});if(!pr.ok)return json({ok:false,error:"Gagal membaca status pembayaran."},502);
          const pay=(await pr.json())[0],paid=!!pay&&pay.status==="paid"&&Number(pay.amount)===5000&&reg.status==="confirmed";
          let whatsappGroupUrl=null;
          if(paid){
            const du=new URL("/rest/v1/session_private_details",supabaseUrl);du.searchParams.set("select","whatsapp_group_url");du.searchParams.set("session_id","eq."+reg.session_id);du.searchParams.set("limit","1");
            const dr=await fetch(du,{headers,signal:AbortSignal.timeout(8000)});if(!dr.ok)return json({ok:false,error:"Pembayaran terkonfirmasi, tetapi link grup belum dapat dimuat."},502);
            whatsappGroupUrl=(await dr.json())[0]?.whatsapp_group_url||null;
          }
          return json({ok:true,status:paid?"paid":"pending",confirmed:paid,whatsappGroupUrl});
        }catch(e){return json({ok:false,error:"Gagal memeriksa status pembayaran: "+String(e?.message||e)},502);}
      }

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
