const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

async function createOfflineSettlementInvoice({base,key,gatewayKey,orderId,paymentMethod}){
  const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
  const oq=new URL("/rest/v1/offline_payments",base);oq.searchParams.set("select","order_id");oq.searchParams.set("order_id","eq."+orderId);oq.searchParams.set("limit","1");
  const op=await fetch(oq,{headers:h});if(!op.ok)throw new Error("Gagal memeriksa pesanan offline.");if(!(await op.json()).length)throw new Error("Pesanan offline tidak ditemukan.");
  const rq=new URL("/rest/v1/offline_registrations",base);rq.searchParams.set("select","fee_amount,event_id");rq.searchParams.set("order_id","eq."+orderId);
  const rr=await fetch(rq,{headers:h});if(!rr.ok)throw new Error("Gagal menghitung total biaya.");const regs=await rr.json();const total=regs.reduce((n,x)=>n+Number(x.fee_amount||0),0);if(!total||!regs[0]?.event_id)throw new Error("Total tagihan tidak ditemukan.");
  const iq=new URL("/rest/v1/offline_payment_installments",base);iq.searchParams.set("select","id,installment_type,amount,total_amount,status,provider_reference,invoice_code,qris_payload,expires_at,payment_method");iq.searchParams.set("order_id","eq."+orderId);iq.searchParams.set("order","created_at.asc");
  const ir=await fetch(iq,{headers:h});if(!ir.ok)throw new Error("Gagal membaca riwayat pembayaran.");const installments=await ir.json();
  const pending=installments.find(x=>x.status==="pending"&&x.expires_at&&Date.parse(x.expires_at)>Date.now());
  if(pending){if(!pending.qris_payload)throw new Error("Invoice pembayaran masih diproses.");return {ok:true,type:"offline_installment",invoice:{id:pending.provider_reference,invoice:pending.invoice_code,amount:pending.amount,totalAmount:pending.total_amount,qrisPayload:pending.qris_payload,expiresAt:pending.expires_at,paymentPlan:pending.installment_type}};}
  const paid=installments.filter(x=>x.status==="paid").reduce((n,x)=>n+Number(x.amount||0),0),remaining=Math.max(0,total-paid);if(remaining<=0)return {ok:false,error:"Pesanan sudah LUNAS."};
  const method=paymentMethod||[...installments].reverse().find(x=>x.payment_method)?.payment_method||"qris_all_payment";
  const gateway=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+gatewayKey},body:JSON.stringify({amount:remaining,description:"PELUNASAN TOUR OFFLINE - "+orderId,idempotency_key:"offline-"+orderId+"-settlement-"+paid+"-"+Date.now(),payment_method:method}),signal:AbortSignal.timeout(15000)});
  const gd=await gateway.json();if(!gateway.ok||!gd.payment||!gd.qris_payload)throw new Error(gd.error||"Gateway gagal membuat invoice pelunasan.");
  const saved=await fetch(new URL("/rest/v1/offline_payment_installments",base),{method:"POST",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({order_id:orderId,event_id:regs[0].event_id,installment_type:"pelunasan",amount:gd.payment.amount,total_amount:gd.payment.total_amount,payment_method:method,provider:"swebe_pay",provider_reference:gd.payment.id,invoice_code:gd.payment.invoice,qris_payload:gd.qris_payload,expires_at:gd.payment.expires_at,status:"pending"}),signal:AbortSignal.timeout(10000)});
  if(!saved.ok)throw new Error("Invoice dibuat tetapi gagal disimpan: "+(await saved.text()).slice(0,250));
  return {ok:true,type:"offline_installment",invoice:{id:gd.payment.id,invoice:gd.payment.invoice,amount:gd.payment.amount,uniqueCode:gd.payment.unique_code,totalAmount:gd.payment.total_amount,qrisPayload:gd.qris_payload,expiresAt:gd.payment.expires_at,paymentPlan:"pelunasan"}};
}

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

      if (url.pathname === "/api/webhooks/swebe-pay" && request.method === "POST") {
        try {
          if (!env.SWEBE_PAY_WEBHOOK_SECRET) return json({ ok:false, error:"Webhook secret belum dikonfigurasi." },503);
          const rawBody = await request.text();
          const supplied = request.headers.get("x-swebe-signature") || "";
          const match = supplied.match(/^sha256=([a-f0-9]{64})$/i);
          if (!match) return json({ ok:false, error:"Signature webhook tidak valid." },401);
          const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SWEBE_PAY_WEBHOOK_SECRET), { name:"HMAC", hash:"SHA-256" }, false, ["verify"]);
          const signatureBytes = Uint8Array.from(match[1].match(/.{2}/g), x => parseInt(x,16));
          const valid = await crypto.subtle.verify("HMAC", key, signatureBytes, new TextEncoder().encode(rawBody));
          if (!valid) return json({ ok:false, error:"Verifikasi signature gagal." },401);
          const event = JSON.parse(rawBody);
          if (event.type === "webhook.test" && event.data?.test === true) {
            return json({ ok:true, test:true, message:"Signature webhook valid; FT SWEBE menerima event uji tanpa mengubah transaksi." });
          }
          if (event.type !== "payment.paid" || !event.data?.id || event.data.status !== "PAID" || event.data.currency !== "IDR") {
            return json({ok:false,error:"Format event pembayaran tidak didukung."},422);
          }
          const amount = Number(event.data.amount), totalAmount = Number(event.data.total_amount), uniqueCode = Number(event.data.unique_code);
          if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(totalAmount) || !Number.isSafeInteger(uniqueCode) || amount < 1 || uniqueCode < 0 || uniqueCode > 200 || totalAmount !== amount + uniqueCode) {
            return json({ ok:false, error:"Nominal pembayaran tidak konsisten." },422);
          }
          const supabaseUrl = env.SUPABASE_URL, secretKey = env.SUPABASE_SECRET_KEY;
          if (!supabaseUrl || !secretKey) return json({ ok:false, error:"Konfigurasi database belum tersedia." },503);
          const headers = { apikey:secretKey, authorization:"Bearer "+secretKey, "content-type":"application/json" };
          const installmentUrl=new URL("/rest/v1/offline_payment_installments",supabaseUrl);
          installmentUrl.searchParams.set("select","id,order_id,amount,total_amount,status");
          installmentUrl.searchParams.set("provider","eq.swebe_pay");
          installmentUrl.searchParams.set("provider_reference","eq."+String(event.data.id));
          installmentUrl.searchParams.set("limit","2");
          const ir=await fetch(installmentUrl,{headers,signal:AbortSignal.timeout(10000)});
          if(!ir.ok)return json({ok:false,error:"Gagal mencari cicilan Tour Offline."},502);
          const installmentRows=await ir.json();
          if(installmentRows.length>1)return json({ok:false,error:"Referensi cicilan tidak unik."},409);
          if(installmentRows.length===1){
            const installment=installmentRows[0];
            if(Number(installment.amount)!==amount||Number(installment.total_amount)!==totalAmount)return json({ok:false,error:"Nominal cicilan tidak cocok."},409);
            const paidAt=Number.isNaN(Date.parse(event.data.paid_at))?new Date().toISOString():new Date(event.data.paid_at).toISOString();
            const settled=await fetch(new URL("/rest/v1/rpc/settle_offline_installment",supabaseUrl),{method:"POST",headers,body:JSON.stringify({p_installment_id:installment.id,p_paid_at:paidAt,p_owner_user_id:null}),signal:AbortSignal.timeout(12000)});
            if(!settled.ok)return json({ok:false,error:"Cicilan diterima gateway tetapi gagal dicatat: "+(await settled.text()).slice(0,300)},502);
            return json({ok:true,paid:true,order_id:installment.order_id,type:"offline_installment",result:await settled.json()});
          }
          const offlineUrl=new URL("/rest/v1/offline_payments",supabaseUrl);
          offlineUrl.searchParams.set("select","id,order_id,amount,total_amount,status");offlineUrl.searchParams.set("provider","eq.swebe_pay");offlineUrl.searchParams.set("provider_reference","eq."+String(event.data.id));offlineUrl.searchParams.set("limit","2");
          const ofr=await fetch(offlineUrl,{headers,signal:AbortSignal.timeout(10000)});if(!ofr.ok)return json({ok:false,error:"Gagal mencari pembayaran Tour Offline."},502);
          const offlineRows=await ofr.json();if(offlineRows.length>1)return json({ok:false,error:"Referensi pembayaran offline tidak unik."},409);
          if(offlineRows.length===1){
            const o=offlineRows[0];if(Number(o.amount)!==amount||Number(o.total_amount)!==totalAmount)return json({ok:false,error:"Nominal invoice offline tidak cocok (amount/total_amount)."},409);
            if(!["pending","paid","expired"].includes(o.status))return json({ok:false,error:"Status pesanan offline tidak valid."},409);
            const paidAt=Number.isNaN(Date.parse(event.data.paid_at))?new Date().toISOString():new Date(event.data.paid_at).toISOString();
            if(o.status!=="paid"){const p=new URL("/rest/v1/offline_payments",supabaseUrl);p.searchParams.set("id","eq."+o.id);p.searchParams.set("status","in.(pending,expired)");const pr=await fetch(p,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"paid",paid_at:paidAt})});if(!pr.ok)return json({ok:false,error:"Gagal menandai pembayaran offline lunas."},502);if(!(await pr.json()).length)return json({ok:false,error:"Status pembayaran berubah."},409);}
            const r=new URL("/rest/v1/offline_registrations",supabaseUrl);r.searchParams.set("order_id","eq."+o.order_id);r.searchParams.set("status","in.(pending,expired)");const cr=await fetch(r,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"confirmed"})});if(!cr.ok)return json({ok:false,error:"Pembayaran offline tercatat tetapi konfirmasi slot gagal."},502);
            if(!(await cr.json()).length){const v=new URL("/rest/v1/offline_registrations",supabaseUrl);v.searchParams.set("select","id,status");v.searchParams.set("order_id","eq."+o.order_id);const vr=await fetch(v,{headers});const rows=vr.ok?await vr.json():[];if(!rows.length||rows.some(x=>x.status!=="confirmed"))return json({ok:false,error:"Konfirmasi slot offline belum lengkap."},502);}
            return json({ok:true,paid:true,order_id:o.order_id,type:"offline"});
          }
          const txUrl = new URL("/rest/v1/payment_transactions",supabaseUrl);
          txUrl.searchParams.set("select","id,registration_id,amount,status");
          txUrl.searchParams.set("provider","eq.swebe_pay");
          txUrl.searchParams.set("provider_reference","eq."+String(event.data.id));
          txUrl.searchParams.set("limit","2");
          const txResponse = await fetch(txUrl,{headers,signal:AbortSignal.timeout(10000)});
          if (!txResponse.ok) return json({ok:false,error:"Gagal mencari transaksi FT SWEBE."},502);
          const transactions = await txResponse.json();
          if (transactions.length !== 1) return json({ok:false,error:"Transaksi gateway tidak ditemukan atau tidak unik."},404);
          const tx = transactions[0];
          if (Number(tx.amount) !== amount) return json({ok:false,error:"Nominal dasar invoice tidak cocok."},409);
          if (!["pending","paid"].includes(tx.status)) return json({ok:false,error:"Transaksi FT SWEBE bukan berstatus pending atau paid."},409);
          const paidAt = Number.isNaN(Date.parse(event.data.paid_at)) ? new Date().toISOString() : new Date(event.data.paid_at).toISOString();
          if (tx.status === "pending") {
            const patchUrl = new URL("/rest/v1/payment_transactions",supabaseUrl);
            patchUrl.searchParams.set("id","eq."+tx.id);
            patchUrl.searchParams.set("status","eq.pending");
            const patch = await fetch(patchUrl,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"paid",paid_at:paidAt}),signal:AbortSignal.timeout(10000)});
            if (!patch.ok) return json({ok:false,error:"Gagal memperbarui status pembayaran."},502);
            const updated = await patch.json();
            if (!updated.length) return json({ok:false,error:"Status transaksi berubah; perlu pemeriksaan ulang."},409);
          }
          // Confirm the registration directly through PostgREST. This avoids
          // depending on a cached RPC signature; the service role must have
          // UPDATE permission on public.registrations.
          const registrationUrl = new URL("/rest/v1/registrations",supabaseUrl);
          registrationUrl.searchParams.set("id","eq."+tx.registration_id);
          registrationUrl.searchParams.set("status","in.(pending,confirmed)");
          const registrationPatch = await fetch(registrationUrl,{
            method:"PATCH",
            headers:{...headers,Prefer:"return=representation"},
            body:JSON.stringify({status:"confirmed"}),
            signal:AbortSignal.timeout(10000)
          });
          if (!registrationPatch.ok) {
            const dbError = (await registrationPatch.text()).slice(0,1200);
            return json({ok:false,error:"Pembayaran tercatat tetapi konfirmasi pendaftaran gagal.",database_status:registrationPatch.status,database_error:dbError||"Tidak ada detail dari database."},502);
          }
          const confirmedRows = await registrationPatch.json();
          if (!confirmedRows.length) {
            const checkUrl = new URL("/rest/v1/registrations",supabaseUrl);
            checkUrl.searchParams.set("select","id,status");
            checkUrl.searchParams.set("id","eq."+tx.registration_id);
            checkUrl.searchParams.set("limit","1");
            const checkResponse = await fetch(checkUrl,{headers,signal:AbortSignal.timeout(8000)});
            const currentRows = checkResponse.ok ? await checkResponse.json() : [];
            if (currentRows[0]?.status !== "confirmed") {
              return json({ok:false,error:"Pembayaran tercatat tetapi pendaftaran tidak ditemukan atau belum terkonfirmasi.",database_status:404},404);
            }
          }
          return json({ok:true,paid:true,registration_id:tx.registration_id});
        } catch (error) {
          return json({ok:false,error:String(error?.message||"Webhook gagal diproses.")},500);
        }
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
          if (user.banned_until && Date.parse(user.banned_until) > Date.now()) return json({ ok:false, error:"Akun dinonaktifkan. Hubungi Owner SWEBE." },403);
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
      const syncExpiredOfflinePayments = async (base,key) => {
        const headers={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
        const q=new URL("/rest/v1/offline_payments",base);
        q.searchParams.set("select","id,order_id,expires_at,status");
        q.searchParams.set("status","in.(pending,expired)");
        q.searchParams.set("expires_at","lte."+new Date().toISOString());
        q.searchParams.set("limit","500");
        const response=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw new Error("Gagal memeriksa invoice Tour Offline yang kedaluwarsa.");
        const rows=await response.json();
        for(const payment of rows){
          const expiry=Date.parse(payment.expires_at||"");
          if(!Number.isFinite(expiry)||expiry>Date.now())continue;
          if(payment.status==="pending"){
            const patch=new URL("/rest/v1/offline_payments",base);
            patch.searchParams.set("id","eq."+payment.id);
            patch.searchParams.set("status","eq.pending");
            const updated=await fetch(patch,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"expired"}),signal:AbortSignal.timeout(10000)});
            if(!updated.ok)throw new Error("Gagal memperbarui status invoice kedaluwarsa.");
          }
          // Release capacity immediately when the invoice expires.
          // The payment's amount reservation/reconciliation remains a separate process.
          // A verified late PAID webhook or owner manual confirmation can restore it,
          // subject to the capacity check in owner_confirm_offline_payment.
          const registrations=new URL("/rest/v1/offline_registrations",base);
          registrations.searchParams.set("order_id","eq."+payment.order_id);
          registrations.searchParams.set("status","eq.pending");
          const released=await fetch(registrations,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({status:"expired"}),signal:AbortSignal.timeout(10000)});
          if(!released.ok)throw new Error("Invoice expired, tetapi status slot gagal diperbarui.");
        }
        return rows.length;
      };

      if (url.pathname === "/api/public/portal-settings" && request.method === "GET") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY;if(!base||!key)return json({ok:false,error:"Server belum dikonfigurasi."},503);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const u=new URL("/rest/v1/portal_settings",base);u.searchParams.set("select","value");u.searchParams.set("key","eq.portal_config");
          const r=await fetch(u,{headers:h,signal:AbortSignal.timeout(8000)});if(!r.ok)return json({ok:false,error:"Gagal memuat konfigurasi portal."},502);
          const rows=await r.json();return json({ok:true,config:rows[0]?.value||{}});
        } catch(e){return json({ok:false,error:"Konfigurasi portal tidak tersedia."},502);}
      }
      if (url.pathname === "/api/public/offline/events" && request.method === "GET") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY;if(!base||!key)return json({ok:false,error:"Server belum dikonfigurasi."},503);
          await syncExpiredOfflinePayments(base,key);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const makeEventUrl=(withVisibility)=>{const u=new URL("/rest/v1/offline_events",base);u.searchParams.set("select",withVisibility?"id,title,description,poster_url,event_date,location,registration_fee,status,allow_dp,is_homepage_visible,is_archived":"id,title,description,poster_url,event_date,location,registration_fee,status,allow_dp");u.searchParams.set("status","eq.open");u.searchParams.set("event_date","gte."+new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));if(withVisibility){u.searchParams.set("is_homepage_visible","eq.true");u.searchParams.set("is_archived","eq.false");}u.searchParams.set("order","event_date.asc");return u;};
          let er=await fetch(makeEventUrl(true),{headers:h});let supportsVisibility=true;
          if(!er.ok){const detail=await er.clone().text();if(/is_homepage_visible|is_archived|column .* does not exist/i.test(detail)){supportsVisibility=false;er=await fetch(makeEventUrl(false),{headers:h});}}
          if(!er.ok)return json({ok:false,error:"Gagal memuat turnamen."},502);
          const events=await er.json(),ids=events.map(x=>x.id);let modes=[],regs=[];
          if(ids.length){const filter="in.("+ids.join(",")+")";const [mr,rr]=await Promise.all([fetch(new URL("/rest/v1/offline_event_modes?select=id,event_id,mode,max_slots,allow_multi_slot,max_slots_per_team&event_id="+encodeURIComponent(filter),base),{headers:h}),fetch(new URL("/rest/v1/offline_registrations?select=event_mode_id,status&event_id="+encodeURIComponent(filter),base),{headers:h})]);if(!mr.ok||!rr.ok)return json({ok:false,error:"Gagal memuat kuota."},502);modes=await mr.json();regs=await rr.json();}
          const layoutUrl=new URL("/rest/v1/portal_settings",base);layoutUrl.searchParams.set("select","key,value");layoutUrl.searchParams.set("key","eq.offline_event_layout");
          const lr=await fetch(layoutUrl,{headers:h});let layout={desktop:3,mobile:3};
          if(lr.ok){const rows=await lr.json();if(rows[0]?.value)layout={...layout,...rows[0].value};}

          return json({ok:true,layout,settingsSchemaReady:supportsVisibility,events:events.map(e=>({...e,modes:modes.filter(m=>m.event_id===e.id).map(m=>{const used=regs.filter(r=>r.event_mode_id===m.id&&["pending","confirmed"].includes(r.status)).length;return {...m,registered_slots:used,remaining_slots:Math.max(0,m.max_slots-used)};})}))});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/public/offline/register" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY;if(!base||!key||!env.SWEBE_PAY_API_KEY)return json({ok:false,error:"Konfigurasi pembayaran belum lengkap."},503);
          const b=await request.json(),eventId=String(b.eventId||""),modeId=String(b.modeId||""),team=String(b.teamName||"").trim(),captain=String(b.captainName||"").trim(),wa=String(b.whatsapp||"").trim().replace(/[^0-9+]/g,""),slots=Number(b.slots||1),paymentMethod=String(b.paymentMethod||"qris_all_payment"),paymentPlan=String(b.paymentPlan||"full");
          if(!["qris_all_payment","dana_app"].includes(paymentMethod)||!["full","dp"].includes(paymentPlan))return json({ok:false,error:"Metode atau skema pembayaran tidak valid."},400);if(!/^[0-9a-f-]{36}$/i.test(eventId)||!/^[0-9a-f-]{36}$/i.test(modeId)||team.length<2||team.length>60||captain.length<2||captain.length>60||wa.replace(/\D/g,"").length<9||wa.length>20||!Number.isSafeInteger(slots)||slots<1||slots>30)return json({ok:false,error:"Periksa data tim dan jumlah slot."},400);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};const eventCheckUrl=new URL("/rest/v1/offline_events",base);eventCheckUrl.searchParams.set("select","id,status,event_date,allow_dp,is_homepage_visible,is_archived");eventCheckUrl.searchParams.set("id","eq."+eventId);eventCheckUrl.searchParams.set("limit","1");const eventCheckRes=await fetch(eventCheckUrl,{headers:h,signal:AbortSignal.timeout(8000)});if(!eventCheckRes.ok)return json({ok:false,error:"Gagal memeriksa status turnamen."},502);const eventCheck=(await eventCheckRes.json())[0];const jakartaToday=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());if(!eventCheck||eventCheck.status!=="open"||eventCheck.event_date<jakartaToday||eventCheck.is_homepage_visible===false||eventCheck.is_archived===true)return json({ok:false,error:"Pendaftaran turnamen ini sudah ditutup."},409);if(paymentPlan==="dp"&&eventCheck.allow_dp!==true)return json({ok:false,error:"Pembayaran DP tidak diaktifkan untuk turnamen ini."},409);let userId=null;const auth=request.headers.get("authorization")||"";
          if(auth.startsWith("Bearer ")){const u=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth}});if(!u.ok)return json({ok:false,error:"Sesi login tidak valid."},401);userId=(await u.json()).id;}
          let accessCode=null,accessHash=null;
          if(!userId){
            const supplied=String(b.guestAccessCode||"").trim().toUpperCase();
            if(supplied){
              if(!/^[A-F0-9]{18,24}$/.test(supplied))return json({ok:false,error:"Kode akses Guest tidak valid."},400);
              accessCode=supplied;accessHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessCode))),x=>x.toString(16).padStart(2,"0")).join("");
              const [a1,a2]=await Promise.all([fetch(new URL("/rest/v1/registrations?select=id&guest_code_hash=eq."+accessHash+"&limit=1",base),{headers:h}),fetch(new URL("/rest/v1/offline_payments?select=order_id&access_code_hash=eq."+accessHash+"&limit=1",base),{headers:h})]);
              if(!a1.ok||!a2.ok)return json({ok:false,error:"Gagal memvalidasi kode Guest."},502);
              if(!(await a1.json()).length&&!(await a2.json()).length)return json({ok:false,error:"Kode akses Guest belum terdaftar."},403);
            }else{accessCode=Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();accessHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessCode))),x=>x.toString(16).padStart(2,"0")).join("");}
          }
          const reserve=await fetch(new URL("/rest/v1/rpc/create_offline_order",base),{method:"POST",headers:h,body:JSON.stringify({p_event_id:eventId,p_event_mode_id:modeId,p_team_name:team,p_captain_name:captain,p_whatsapp:wa,p_slot_count:slots,p_user_id:userId,p_access_code_hash:accessHash})});
          if(!reserve.ok)return json({ok:false,error:"Pendaftaran gagal: "+(await reserve.text()).slice(0,350)},409);
          const order=await reserve.json();
          let gateway;try{const g=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:paymentPlan==="dp"?Math.ceil((order.amount*slots)/2):order.amount*slots,description:"TOUR OFFLINE "+(paymentPlan==="dp"?"DP 50%":"LUNAS")+" - "+team+" - "+slots+" SLOT",idempotency_key:"offline-"+order.order_id+(paymentPlan==="dp"?"-dp":""),payment_method:paymentMethod}),signal:AbortSignal.timeout(15000)});gateway=await g.json();if(!g.ok||!gateway.payment||!gateway.qris_payload)throw new Error(gateway.error||"Gateway gagal membuat QRIS.");}catch(e){const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("order_id","eq."+order.order_id);await fetch(p,{method:"PATCH",headers:h,body:JSON.stringify({status:"failed"})});const r=new URL("/rest/v1/offline_registrations",base);r.searchParams.set("order_id","eq."+order.order_id);await fetch(r,{method:"PATCH",headers:h,body:JSON.stringify({status:"cancelled"})});return json({ok:false,error:"Invoice gagal dibuat: "+e.message},502);}
          const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("order_id","eq."+order.order_id);
          if(paymentPlan==="dp"){
            const ir=await fetch(new URL("/rest/v1/offline_payment_installments",base),{method:"POST",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({order_id:order.order_id,event_id:eventId,installment_type:"dp",amount:gateway.payment.amount,total_amount:gateway.payment.total_amount,payment_method:paymentMethod,provider:"swebe_pay",provider_reference:gateway.payment.id,invoice_code:gateway.payment.invoice,qris_payload:gateway.qris_payload,expires_at:gateway.payment.expires_at,status:"pending"}),signal:AbortSignal.timeout(10000)});
            if(!ir.ok)return json({ok:false,error:"Invoice DP dibuat tetapi gagal disimpan: "+(await ir.text()).slice(0,300)},502);
          }else{
            const saved=await fetch(p,{method:"PATCH",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({provider_reference:gateway.payment.id,invoice_code:gateway.payment.invoice,amount:gateway.payment.amount,total_amount:gateway.payment.total_amount,qris_payload:gateway.qris_payload,expires_at:gateway.payment.expires_at})});if(!saved.ok)return json({ok:false,error:"Invoice dibuat tetapi gagal disimpan ke pesanan. Hubungi admin."},502);
          }
          const rr=new URL("/rest/v1/offline_registrations",base);rr.searchParams.set("select","registration_code,slot_number");rr.searchParams.set("order_id","eq."+order.order_id);rr.searchParams.set("order","slot_number.asc");const registrations=await (await fetch(rr,{headers:h})).json();
          return json({ok:true,order:{id:order.order_id,teamName:team,slots,registrations,accessCode,member:!!userId},invoice:{id:gateway.payment.id,invoice:gateway.payment.invoice,amount:gateway.payment.amount,uniqueCode:gateway.payment.unique_code,totalAmount:gateway.payment.total_amount,expiresAt:gateway.payment.expires_at,qrisPayload:gateway.qris_payload,paymentMethod,paymentPlan}},201);
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/public/offline/payment-status" && request.method === "GET") {
        try{
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,orderId=url.searchParams.get("orderId")||"",guest=url.searchParams.get("guestCode")||"";if(!base||!key||!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"},p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("select","order_id,event_mode_id,status,slot_count,access_code_hash");p.searchParams.set("order_id","eq."+orderId);p.searchParams.set("limit","1");
          const pr=await fetch(p,{headers:h});if(!pr.ok)return json({ok:false,error:"Gagal memeriksa pembayaran."},502);const payment=(await pr.json())[0];if(!payment)return json({ok:false,error:"Pesanan tidak ditemukan."},404);
          let authorized=false;const auth=request.headers.get("authorization")||"";if(auth.startsWith("Bearer ")){const u=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth}});if(u.ok){const user=await u.json(),r=new URL("/rest/v1/offline_registrations",base);r.searchParams.set("select","user_id");r.searchParams.set("order_id","eq."+orderId);r.searchParams.set("limit","1");const rows=await (await fetch(r,{headers:h})).json();authorized=rows[0]?.user_id===user.id;}}
          if(!authorized&&guest&&payment.access_code_hash){const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(guest.toUpperCase()))),x=>x.toString(16).padStart(2,"0")).join("");authorized=hash===payment.access_code_hash;}if(!authorized)return json({ok:false,error:"Akses pesanan ditolak."},403);
          const il=new URL("/rest/v1/offline_payment_installments",base);il.searchParams.set("select","id,installment_type,amount,total_amount,status,paid_at,expires_at,provider_reference,invoice_code,qris_payload");il.searchParams.set("order_id","eq."+orderId);il.searchParams.set("order","created_at.asc");
          const ilr=await fetch(il,{headers:h});if(!ilr.ok)return json({ok:false,error:"Gagal membaca riwayat cicilan."},502);const installments=await ilr.json();
          let paidAmount=0,totalAmount=0,latestPending=null;
          if(installments.length){const rr=new URL("/rest/v1/offline_registrations",base);rr.searchParams.set("select","fee_amount");rr.searchParams.set("order_id","eq."+orderId);const rrr=await fetch(rr,{headers:h});if(!rrr.ok)return json({ok:false,error:"Gagal menghitung total biaya."},502);totalAmount=(await rrr.json()).reduce((s,x)=>s+Number(x.fee_amount||0),0);paidAmount=installments.filter(x=>x.status==="paid").reduce((s,x)=>s+Number(x.amount||0),0);latestPending=[...installments].reverse().find(x=>x.status==="pending")||null;}
          let mode=null,group=null;if(payment.status==="paid"){const m=new URL("/rest/v1/offline_event_modes",base);m.searchParams.set("select","mode,whatsapp_group_url");m.searchParams.set("id","eq."+payment.event_mode_id);const rows=await (await fetch(m,{headers:h})).json();mode=rows[0]?.mode||null;group=rows[0]?.whatsapp_group_url||null;}
          const r=new URL("/rest/v1/offline_registrations",base);r.searchParams.set("select","registration_code,slot_number,status,team_name");r.searchParams.set("order_id","eq."+orderId);r.searchParams.set("order","slot_number.asc");const registrations=await (await fetch(r,{headers:h})).json();
          return json({ok:true,paid:payment.status==="paid"||(installments.length>0&&paidAmount>=totalAmount),status:installments.length?(paidAmount>=totalAmount?"paid":paidAmount>0?"dp":"pending"):payment.status,paymentStatus:installments.length?(paidAmount>=totalAmount?"LUNAS":paidAmount>0?"DP · BELUM LUNAS":"BELUM BAYAR"):payment.status,paidAmount,totalAmount,remainingAmount:Math.max(0,totalAmount-paidAmount),installments,mode,whatsappGroupUrl:payment.status==="paid"||paidAmount>=totalAmount?group:null,registrations});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/public/payment-status" && request.method === "GET") {
        try {
          const supabaseUrl=env.SUPABASE_URL, secretKey=env.SUPABASE_SECRET_KEY;
          if(!supabaseUrl||!secretKey)return json({ok:false,error:"Server belum dikonfigurasi."},503);
          const registrationId=url.searchParams.get("registrationId")||"";
          const guestCode=url.searchParams.get("guestCode")||"";
          if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"Kode pendaftaran tidak valid."},400);
          const headers={apikey:secretKey,authorization:"Bearer "+secretKey,"content-type":"application/json"};
          const authHeader=request.headers.get("authorization")||"";
          let userId=null;
          if(authHeader.startsWith("Bearer ")){
            const userResponse=await fetch(new URL("/auth/v1/user",supabaseUrl),{headers:{apikey:secretKey,authorization:authHeader},signal:AbortSignal.timeout(8000)});
            if(!userResponse.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
            userId=(await userResponse.json()).id;
          }
          const regUrl=new URL("/rest/v1/registrations",supabaseUrl);
          regUrl.searchParams.set("select","id,user_id,guest_code_hash,status,session_id");
          regUrl.searchParams.set("id","eq."+registrationId);regUrl.searchParams.set("limit","1");
          const regResponse=await fetch(regUrl,{headers,signal:AbortSignal.timeout(8000)});
          if(!regResponse.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);
          const registration=(await regResponse.json())[0];
          if(!registration)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
          let authorized=false;
          if(registration.user_id&&userId)authorized=registration.user_id===userId;
          else if(!registration.user_id&&guestCode&&registration.guest_code_hash){
            const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(guestCode.toUpperCase()));
            const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
            authorized=hash===registration.guest_code_hash;
          }
          if(!authorized)return json({ok:false,error:"Tidak memiliki akses untuk melihat status pendaftaran ini."},403);
          const txUrl=new URL("/rest/v1/payment_transactions",supabaseUrl);
          txUrl.searchParams.set("select","status,provider,provider_reference");
          txUrl.searchParams.set("registration_id","eq."+registration.id);txUrl.searchParams.set("limit","1");
          const txResponse=await fetch(txUrl,{headers,signal:AbortSignal.timeout(8000)});
          if(!txResponse.ok)return json({ok:false,error:"Gagal memeriksa transaksi pembayaran."},502);
          const transaction=(await txResponse.json())[0];
          const paid=transaction?.provider==="swebe_pay"&&transaction.status==="paid"&&registration.status==="confirmed";
          let whatsappGroupUrl=null;
          if(paid){
            const groupUrl=new URL("/rest/v1/session_private_details",supabaseUrl);
            groupUrl.searchParams.set("select","whatsapp_group_url");
            groupUrl.searchParams.set("session_id","eq."+registration.session_id);groupUrl.searchParams.set("limit","1");
            const groupResponse=await fetch(groupUrl,{headers,signal:AbortSignal.timeout(8000)});
            if(groupResponse.ok)whatsappGroupUrl=(await groupResponse.json())[0]?.whatsapp_group_url||null;
          }
          return json({ok:true,paid,status:paid?"paid":transaction?.status||"pending",whatsappGroupUrl});
        }catch(error){return json({ok:false,error:String(error?.message||"Gagal memeriksa pembayaran.")},502);}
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
          const paymentMethod=String(body.paymentMethod||"qris_all_payment");
          if(!["qris_all_payment","dana_app"].includes(paymentMethod))return json({ok:false,error:"Metode pembayaran tidak valid."},400);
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
          let code=null,guestHash=null;
          if(!userId){
            const supplied=String(body.guestAccessCode||"").trim().toUpperCase();
            if(supplied){
              if(!/^[A-F0-9]{18,24}$/.test(supplied))return json({ok:false,error:"Kode akses Guest tidak valid."},400);
              code=supplied;guestHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");
              const [a1,a2]=await Promise.all([fetch(new URL("/rest/v1/registrations?select=id&guest_code_hash=eq."+guestHash+"&limit=1",supabaseUrl),{headers}),fetch(new URL("/rest/v1/offline_payments?select=order_id&access_code_hash=eq."+guestHash+"&limit=1",supabaseUrl),{headers})]);
              if(!a1.ok||!a2.ok)return json({ok:false,error:"Gagal memvalidasi kode Guest."},502);
              if(!(await a1.json()).length&&!(await a2.json()).length)return json({ok:false,error:"Kode akses Guest belum terdaftar."},403);
            }else{code=Array.from(crypto.getRandomValues(new Uint8Array(9)),b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();guestHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");}
          }
          const teamRes=await fetch(new URL("/rest/v1/teams",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp,created_by:userId}),signal:AbortSignal.timeout(10000)});
          if(!teamRes.ok){const d=await teamRes.text();return json({ok:false,error:"Gagal menyimpan data tim: "+d.slice(0,300)},502);}
          const team=(await teamRes.json())[0];
          const registrationCode="SWB-"+code.slice(0,8);
          const regRes=await fetch(new URL("/rest/v1/registrations",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({registration_code:registrationCode,team_id:team.id,session_id:sessionId,user_id:userId,fee_amount:5000,status:"pending",guest_code_hash:guestHash,payment_expires_at:new Date(Date.now()+15*60*1000).toISOString()}),signal:AbortSignal.timeout(10000)});
          if(!regRes.ok){await fetch(new URL("/rest/v1/teams?id=eq."+team.id,supabaseUrl),{method:"DELETE",headers});const d=await regRes.text();return json({ok:false,error:"Gagal menyimpan pendaftaran: "+d.slice(0,300)},502);}
          const registration=(await regRes.json())[0];
          const payRes=await fetch(new URL("/rest/v1/payment_transactions",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({registration_id:registration.id,provider:"manual_qris",provider_reference:null,amount:5000,status:"pending",payment_method:paymentMethod}),signal:AbortSignal.timeout(10000)});
          if(!payRes.ok){await fetch(new URL("/rest/v1/registrations?id=eq."+registration.id,supabaseUrl),{method:"DELETE",headers});await fetch(new URL("/rest/v1/teams?id=eq."+team.id,supabaseUrl),{method:"DELETE",headers});const d=await payRes.text();return json({ok:false,error:"Data pendaftaran tersimpan, tetapi transaksi pembayaran gagal dibuat: "+d.slice(0,300)},502);}
          let invoice=null, paymentMessage=null;
          if(env.SWEBE_PAY_API_KEY){
            try{
              const gatewayResponse=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:5000,description:"FT 5K - "+teamName+" - "+registrationCode,idempotency_key:"ft-swebe-"+registration.id,payment_method:paymentMethod}),signal:AbortSignal.timeout(15000)});
              const gatewayData=await gatewayResponse.json();
              if(!gatewayResponse.ok||!gatewayData.payment||!gatewayData.qris_payload) throw new Error(gatewayData.error||"Gateway belum dapat membuat QR checkout.");
              const patchUrl=new URL("/rest/v1/payment_transactions?registration_id=eq."+registration.id,supabaseUrl);
              const patch=await fetch(patchUrl,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({provider:"swebe_pay",provider_reference:gatewayData.payment.id,payment_method:paymentMethod}),signal:AbortSignal.timeout(10000)});
              if(!patch.ok) throw new Error("Invoice gateway dibuat tetapi transaksi FT SWEBE gagal ditautkan.");
              invoice={id:gatewayData.payment.id,invoice:gatewayData.payment.invoice,amount:gatewayData.payment.amount,uniqueCode:gatewayData.payment.unique_code,totalAmount:gatewayData.payment.total_amount,expiresAt:gatewayData.payment.expires_at,qrisPayload:gatewayData.qris_payload,paymentMethod:gatewayData.payment_method||paymentMethod,livePaymentEnabled:false};
              paymentMessage=gatewayData.message||"QR checkout berhasil dibuat.";
            }catch(error){paymentMessage=String(error?.message||"SWEBE PAY belum dapat dihubungi.");}
          }else{paymentMessage="Konfigurasi SWEBE_PAY_API_KEY belum tersedia pada Worker FT SWEBE.";}
          return json({ok:true,registration:{id:registration.id,code:registrationCode,teamName,sessionId,fee:5000,status:"pending",member:!!userId,guestAccessCode:userId?null:code},invoice,paymentMessage,message:"Pendaftaran berhasil dibuat. Pembayaran masih menunggu konfirmasi."},201);
        } catch(e) { return json({ok:false,error:"Terjadi kendala saat memproses pendaftaran: "+String(e?.message||e)},502); }
      }

      if (url.pathname === "/api/member/payment-checkout" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,auth=request.headers.get("authorization")||"";
          if(!base||!key||!env.SWEBE_PAY_API_KEY||!auth.startsWith("Bearer "))return json({ok:false,error:"Sesi atau konfigurasi pembayaran tidak tersedia."},401);
          const ur=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(8000)});
          if(!ur.ok)return json({ok:false,error:"Sesi Member tidak valid."},401);
          const user=await ur.json(),body=await request.json(),h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          if(body.orderId&&body.installmentType==="pelunasan"){
            const orderId=String(body.orderId);if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
            const own=new URL("/rest/v1/offline_registrations",base);own.searchParams.set("select","order_id");own.searchParams.set("order_id","eq."+orderId);own.searchParams.set("user_id","eq."+user.id);own.searchParams.set("limit","1");const ownR=await fetch(own,{headers:h});if(!ownR.ok||!(await ownR.json()).length)return json({ok:false,error:"Pesanan tidak ditemukan atau bukan milik akun ini."},404);
            const result=await createOfflineSettlementInvoice({base,key,gatewayKey:env.SWEBE_PAY_API_KEY,orderId,paymentMethod:body.paymentMethod});return json(result,result.ok?200:409);
          }
          if(body.orderId){
            const orderId=String(body.orderId);
            if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
            const q=new URL("/rest/v1/offline_registrations",base);q.searchParams.set("select","order_id,user_id");q.searchParams.set("order_id","eq."+orderId);q.searchParams.set("user_id","eq."+user.id);q.searchParams.set("limit","1");
            const qr=await fetch(q,{headers:h});if(!qr.ok||!(await qr.json()).length)return json({ok:false,error:"Pesanan tidak ditemukan atau bukan milik akun ini."},404);
            const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("select","status,provider,provider_reference,invoice_code,amount,total_amount,qris_payload,expires_at,paid_at");p.searchParams.set("order_id","eq."+orderId);p.searchParams.set("limit","1");
            const pr=await fetch(p,{headers:h});if(!pr.ok)return json({ok:false,error:"Gagal memuat invoice Tour Offline."},502);
            const payment=(await pr.json())[0];if(!payment)return json({ok:false,error:"Invoice tidak ditemukan."},404);
            if(payment.status!=="pending")return json({ok:false,error:payment.status==="paid"?"Pembayaran sudah berhasil.":"Invoice tidak lagi berstatus menunggu pembayaran."},409);
            if(!payment.expires_at||Date.parse(payment.expires_at)<=Date.now())return json({ok:false,error:"Waktu pembayaran telah berakhir. Invoice ini tidak dapat digunakan lagi."},410);
            if(!payment.qris_payload)return json({ok:false,error:"QRIS belum tersedia untuk invoice ini. Hubungi Admin."},409);
            return json({ok:true,type:"offline",invoice:{id:payment.provider_reference,invoice:payment.invoice_code,amount:payment.amount,totalAmount:payment.total_amount,qrisPayload:payment.qris_payload,expiresAt:payment.expires_at}});
          }
          const registrationId=String(body.registrationId||"");
          if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"Kode pendaftaran tidak valid."},400);
          const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,user_id,registration_code,status,session_id,fee_amount,payment_expires_at,team_id");q.searchParams.set("id","eq."+registrationId);q.searchParams.set("user_id","eq."+user.id);q.searchParams.set("limit","1");
          const rr=await fetch(q,{headers:h});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);
          const reg=(await rr.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan atau bukan milik akun ini."},404);
          if(reg.status!=="pending")return json({ok:false,error:"Pendaftaran tidak lagi menunggu pembayaran."},409);
          if(!reg.payment_expires_at||Date.parse(reg.payment_expires_at)<=Date.now())return json({ok:false,error:"Waktu pembayaran telah berakhir. Invoice ini tidak dapat digunakan lagi."},410);
          const tq=new URL("/rest/v1/payment_transactions",base);tq.searchParams.set("select","id,amount,status,provider,provider_reference,payment_method");tq.searchParams.set("registration_id","eq."+registrationId);tq.searchParams.set("limit","1");
          const tr=await fetch(tq,{headers:h});if(!tr.ok)return json({ok:false,error:"Gagal memeriksa transaksi."},502);
          const tx=(await tr.json())[0];if(!tx||tx.status!=="pending"||tx.provider!=="swebe_pay")return json({ok:false,error:"Transaksi tidak tersedia untuk pembayaran ulang."},409);
          const teamQ=new URL("/rest/v1/teams",base);teamQ.searchParams.set("select","team_name");teamQ.searchParams.set("id","eq."+reg.team_id);teamQ.searchParams.set("limit","1");
          const teamR=await fetch(teamQ,{headers:h});const team=teamR.ok?(await teamR.json())[0]:null;
          const gateway=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:Number(tx.amount),description:"SCRIM ONLINE - "+(team?.team_name||"Member")+" - "+reg.registration_code,idempotency_key:"ft-swebe-"+registrationId,payment_method:tx.payment_method||"qris_all_payment"}),signal:AbortSignal.timeout(15000)});
          const gd=await gateway.json();if(!gateway.ok||!gd.payment||!gd.qris_payload)return json({ok:false,error:gd.error||"Gateway belum dapat menyiapkan QRIS."},502);
          if(gd.payment.expires_at&&Date.parse(gd.payment.expires_at)<=Date.now())return json({ok:false,error:"Invoice dari gateway sudah kedaluwarsa. Hubungi Admin untuk pemeriksaan."},409);
          const patch=new URL("/rest/v1/payment_transactions",base);patch.searchParams.set("id","eq."+tx.id);patch.searchParams.set("status","eq.pending");
          const saved=await fetch(patch,{method:"PATCH",headers:{...h,Prefer:"return=minimal"},body:JSON.stringify({provider_reference:gd.payment.id})});
          if(!saved.ok)return json({ok:false,error:"Invoice tersedia tetapi gagal ditautkan ke transaksi."},502);
          return json({ok:true,type:"scrim",invoice:{id:gd.payment.id,invoice:gd.payment.invoice,amount:gd.payment.amount,uniqueCode:gd.payment.unique_code,totalAmount:gd.payment.total_amount,qrisPayload:gd.qris_payload,expiresAt:gd.payment.expires_at}});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/guest/payment-checkout" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,body=await request.json(),code=String(body.accessCode||"").trim().toUpperCase();
          if(!base||!key||!env.SWEBE_PAY_API_KEY||!/^[A-F0-9]{18,24}$/.test(code))return json({ok:false,error:"Kode akses Guest atau konfigurasi pembayaran tidak valid."},400);
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          if(body.orderId&&body.installmentType==="pelunasan"){
            const orderId=String(body.orderId);if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
            const own=new URL("/rest/v1/offline_payments",base);own.searchParams.set("select","order_id");own.searchParams.set("order_id","eq."+orderId);own.searchParams.set("access_code_hash","eq."+hash);own.searchParams.set("limit","1");const ownR=await fetch(own,{headers:h});if(!ownR.ok||!(await ownR.json()).length)return json({ok:false,error:"Pesanan tidak ditemukan untuk kode Guest ini."},404);
            const result=await createOfflineSettlementInvoice({base,key,gatewayKey:env.SWEBE_PAY_API_KEY,orderId,paymentMethod:body.paymentMethod});return json(result,result.ok?200:409);
          }
          if(body.orderId){
            const orderId=String(body.orderId);if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
            const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("select","order_id,status,access_code_hash,provider_reference,invoice_code,amount,total_amount,qris_payload,expires_at");p.searchParams.set("order_id","eq."+orderId);p.searchParams.set("access_code_hash","eq."+hash);p.searchParams.set("limit","1");
            const r=await fetch(p,{headers:h});if(!r.ok)return json({ok:false,error:"Gagal memeriksa invoice Tour Offline."},502);const pay=(await r.json())[0];
            if(!pay)return json({ok:false,error:"Invoice tidak ditemukan untuk kode Guest ini."},404);
            if(pay.status!=="pending")return json({ok:false,error:pay.status==="paid"?"Pembayaran sudah berhasil.":"Invoice tidak lagi menunggu pembayaran."},409);
            if(!pay.expires_at||Date.parse(pay.expires_at)<=Date.now())return json({ok:false,error:"Invoice telah kedaluwarsa."},410);
            if(!pay.qris_payload)return json({ok:false,error:"QRIS invoice belum tersedia. Hubungi Admin."},409);
            return json({ok:true,type:"offline",invoice:{id:pay.provider_reference,invoice:pay.invoice_code,amount:pay.amount,totalAmount:pay.total_amount,qrisPayload:pay.qris_payload,expiresAt:pay.expires_at}});
          }
          const registrationId=String(body.registrationId||"");if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"Kode pendaftaran tidak valid."},400);
          const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,registration_code,status,session_id,team_id,fee_amount,payment_expires_at,guest_code_hash");q.searchParams.set("id","eq."+registrationId);q.searchParams.set("guest_code_hash","eq."+hash);q.searchParams.set("limit","1");
          const rr=await fetch(q,{headers:h});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);const reg=(await rr.json())[0];
          if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan untuk kode Guest ini."},404);
          if(reg.status!=="pending")return json({ok:false,error:"Pendaftaran tidak lagi menunggu pembayaran."},409);
          if(!reg.payment_expires_at||Date.parse(reg.payment_expires_at)<=Date.now())return json({ok:false,error:"Invoice telah kedaluwarsa."},410);
          const tq=new URL("/rest/v1/payment_transactions",base);tq.searchParams.set("select","amount,status,provider,provider_reference,payment_method");tq.searchParams.set("registration_id","eq."+registrationId);tq.searchParams.set("limit","1");
          const tr=await fetch(tq,{headers:h});if(!tr.ok)return json({ok:false,error:"Gagal memeriksa transaksi."},502);const tx=(await tr.json())[0];
          if(!tx||tx.status!=="pending"||tx.provider!=="swebe_pay")return json({ok:false,error:"Transaksi ini tidak tersedia untuk pembayaran QRIS."},409);
          const teamQ=new URL("/rest/v1/teams",base);teamQ.searchParams.set("select","team_name");teamQ.searchParams.set("id","eq."+reg.team_id);teamQ.searchParams.set("limit","1");const teamR=await fetch(teamQ,{headers:h});const team=(teamR.ok?(await teamR.json())[0]:null);
          const gateway=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:Number(tx.amount||reg.fee_amount||5000),description:"FT 5K - "+(team?.team_name||reg.registration_code)+" - "+reg.registration_code,idempotency_key:"ft-swebe-"+registrationId}),signal:AbortSignal.timeout(15000)});
          const gd=await gateway.json();if(!gateway.ok||!gd.payment||!gd.qris_payload)return json({ok:false,error:gd.error||"Gagal memuat invoice QRIS."},502);
          if(tx.provider_reference!==gd.payment.id){const patch=new URL("/rest/v1/payment_transactions?registration_id=eq."+registrationId,base);const saved=await fetch(patch,{method:"PATCH",headers:{...h,Prefer:"return=minimal"},body:JSON.stringify({provider_reference:gd.payment.id})});if(!saved.ok)return json({ok:false,error:"Invoice tersedia tetapi gagal ditautkan."},502);}
          return json({ok:true,type:"scrim",invoice:{id:gd.payment.id,invoice:gd.payment.invoice,amount:gd.payment.amount,uniqueCode:gd.payment.unique_code,totalAmount:gd.payment.total_amount,qrisPayload:gd.qris_payload,expiresAt:gd.payment.expires_at}});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/guest/history" && request.method === "POST") {
          await syncExpiredOfflinePayments(env.SUPABASE_URL,env.SUPABASE_SECRET_KEY);
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,body=await request.json();
          const code=String(body.accessCode||"").trim().toUpperCase();
          if(!base||!key||! /^[A-F0-9]{18,24}$/.test(code))return json({ok:false,error:"Masukkan kode akses Guest yang valid."},400);
          const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));
          const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const rq=new URL("/rest/v1/registrations",base);rq.searchParams.set("select","id,registration_code,status,created_at,session_id,team_id,payment_expires_at");rq.searchParams.set("guest_code_hash","eq."+hash);rq.searchParams.set("order","created_at.desc");rq.searchParams.set("limit","100");
          const oq=new URL("/rest/v1/offline_payments",base);oq.searchParams.set("select","order_id,status,total_amount,paid_at,created_at,provider_reference,invoice_code,amount,qris_payload,expires_at,event_mode_id,access_code_hash");oq.searchParams.set("access_code_hash","eq."+hash);oq.searchParams.set("order","created_at.desc");oq.searchParams.set("limit","100");
          const [rr,pr]=await Promise.all([fetch(rq,{headers:h}),fetch(oq,{headers:h})]);
          if(!rr.ok||!pr.ok)return json({ok:false,error:"Gagal memuat riwayat Guest."},502);
          const regs=await rr.json(),offlinePayments=await pr.json();
          if(!regs.length&&!offlinePayments.length)return json({ok:false,error:"Kode akses tidak ditemukan. Periksa kembali kode Guest kamu."},404);
          const ids=regs.map(x=>x.id),teamIds=[...new Set(regs.map(x=>x.team_id))],sessionIds=[...new Set(regs.map(x=>x.session_id))];
          let tx=[],teams=[],sessions=[],groups=[];
          if(ids.length){const u=new URL("/rest/v1/payment_transactions",base);u.searchParams.set("select","registration_id,amount,status,paid_at,created_at,provider,provider_reference");u.searchParams.set("registration_id","in.("+ids.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)tx=await r.json();}
          if(teamIds.length){const u=new URL("/rest/v1/teams",base);u.searchParams.set("select","id,team_name,captain_name,whatsapp");u.searchParams.set("id","in.("+teamIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)teams=await r.json();}
          if(sessionIds.length){const su=new URL("/rest/v1/sessions",base);su.searchParams.set("select","id,session_name,operational_date,starts_at");su.searchParams.set("id","in.("+sessionIds.join(",")+")");const gu=new URL("/rest/v1/session_private_details",base);gu.searchParams.set("select","session_id,whatsapp_group_url");gu.searchParams.set("session_id","in.("+sessionIds.join(",")+")");const [sr,gr]=await Promise.all([fetch(su,{headers:h}),fetch(gu,{headers:h})]);if(sr.ok)sessions=await sr.json();if(gr.ok)groups=await gr.json();}
          const offlineOrderIds=offlinePayments.map(x=>x.order_id);let offline=[],offlineInstallments=[];
          if(offlineOrderIds.length){const u=new URL("/rest/v1/offline_registrations",base);u.searchParams.set("select","id,registration_code,team_name,captain_name,whatsapp,status,fee_amount,created_at,event_id,event_mode_id,order_id,slot_number");u.searchParams.set("order_id","in.("+offlineOrderIds.join(",")+")");u.searchParams.set("order","created_at.desc");const r=await fetch(u,{headers:h});if(r.ok)offline=await r.json();const iu=new URL("/rest/v1/offline_payment_installments",base);iu.searchParams.set("select","id,order_id,installment_type,amount,total_amount,status,paid_at,expires_at,invoice_code,created_at,manually_confirmed_at,manually_confirmed_by");iu.searchParams.set("order_id","in.("+offlineOrderIds.join(",")+")");iu.searchParams.set("order","created_at.asc");const ir=await fetch(iu,{headers:h});if(ir.ok)offlineInstallments=await ir.json();}
          const eventIds=[...new Set(offline.map(x=>x.event_id))],modeIds=[...new Set(offline.map(x=>x.event_mode_id))];
          let events=[],modes=[];
          if(eventIds.length){const u=new URL("/rest/v1/offline_events",base);u.searchParams.set("select","id,title,event_date,location");u.searchParams.set("id","in.("+eventIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)events=await r.json();}
          if(modeIds.length){const u=new URL("/rest/v1/offline_event_modes",base);u.searchParams.set("select","id,mode,whatsapp_group_url");u.searchParams.set("id","in.("+modeIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)modes=await r.json();}
          const installmentMap=Object.fromEntries(offlineOrderIds.map(id=>[id,offlineInstallments.filter(x=>x.order_id===id)]));const sessionMap=Object.fromEntries(sessions.map(x=>[x.id,x])),teamMap=Object.fromEntries(teams.map(x=>[x.id,x])),txMap=Object.fromEntries(tx.map(x=>[x.registration_id,x])),groupMap=Object.fromEntries(groups.map(x=>[x.session_id,x.whatsapp_group_url])),eventMap=Object.fromEntries(events.map(x=>[x.id,x])),modeMap=Object.fromEntries(modes.map(x=>[x.id,x])),offlinePayMap=Object.fromEntries(offlinePayments.map(x=>[x.order_id,x]));
          return json({ok:true,scrimOnline:regs.map(x=>({...x,team:teamMap[x.team_id]||null,session:sessionMap[x.session_id]||null,payment:txMap[x.id]||null,whatsappGroupUrl:groupMap[x.session_id]||null})),offline:offline.map(x=>({...x,event:eventMap[x.event_id]||null,mode:modeMap[x.event_mode_id]?.mode||null,whatsappGroupUrl:modeMap[x.event_mode_id]?.whatsapp_group_url||null,payment:offlinePayMap[x.order_id]||null,installments:installmentMap[x.order_id]||[],slotCount:offline.filter(y=>y.order_id===x.order_id).length}))});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/guest/update-registration" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,body=await request.json();
          const code=String(body.accessCode||"").trim().toUpperCase(),type=String(body.type||""),id=String(body.id||"");
          const teamName=String(body.teamName||"").trim(),captainName=String(body.captainName||"").trim(),whatsapp=String(body.whatsapp||"").trim().replace(/[^0-9+]/g,"");
          if(!base||!key||! /^[A-F0-9]{18,24}$/.test(code))return json({ok:false,error:"Kode akses Guest tidak valid."},400);
          if(!["scrim","offline"].includes(type)||!/^[0-9a-f-]{36}$/i.test(id))return json({ok:false,error:"Data pendaftaran tidak valid."},400);
          if(teamName.length<2||teamName.length>60||captainName.length<2||captainName.length>60||whatsapp.replace(/\D/g,"").length<9||whatsapp.length>20)return json({ok:false,error:"Nama tim, nama kapten, atau nomor WhatsApp tidak valid."},400);
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          if(type==="scrim"){
            const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,team_id,status");q.searchParams.set("id","eq."+id);q.searchParams.set("guest_code_hash","eq."+hash);q.searchParams.set("limit","1");
            const r=await fetch(q,{headers:h});if(!r.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);const reg=(await r.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
            const tq=new URL("/rest/v1/payment_transactions",base);tq.searchParams.set("select","status");tq.searchParams.set("registration_id","eq."+id);tq.searchParams.set("limit","1");
            const tr=await fetch(tq,{headers:h});if(!tr.ok)return json({ok:false,error:"Gagal memeriksa pembayaran."},502);const tx=(await tr.json())[0];
            if(String(tx?.status||"").toLowerCase()!=="pending")return json({ok:false,error:"Data tidak dapat diubah karena pembayaran bukan PENDING."},409);
            const u=new URL("/rest/v1/teams",base);u.searchParams.set("id","eq."+reg.team_id);
            const saved=await fetch(u,{method:"PATCH",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp})});
            if(!saved.ok)return json({ok:false,error:"Gagal menyimpan perubahan data tim."},502);
          }else{
            const q=new URL("/rest/v1/offline_registrations",base);q.searchParams.set("select","id,order_id");q.searchParams.set("id","eq."+id);q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","1");
            const r=await fetch(q,{headers:h});if(!r.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran offline."},502);const reg=(await r.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
            const pq=new URL("/rest/v1/offline_payments",base);pq.searchParams.set("select","status");pq.searchParams.set("order_id","eq."+reg.order_id);pq.searchParams.set("access_code_hash","eq."+hash);pq.searchParams.set("limit","1");
            const pr=await fetch(pq,{headers:h});if(!pr.ok)return json({ok:false,error:"Gagal memeriksa pembayaran offline."},502);const pay=(await pr.json())[0];if(!pay)return json({ok:false,error:"Pesanan tidak cocok dengan kode Guest."},404);
            if(String(pay.status||"").toLowerCase()!=="pending")return json({ok:false,error:"Data tidak dapat diubah karena pembayaran bukan PENDING."},409);
            const u=new URL("/rest/v1/offline_registrations",base);u.searchParams.set("order_id","eq."+reg.order_id);u.searchParams.set("status","eq.pending");
            const saved=await fetch(u,{method:"PATCH",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp})});
            if(!saved.ok)return json({ok:false,error:"Gagal menyimpan perubahan data offline."},502);
          }
          return json({ok:true,message:"Data pendaftaran berhasil diperbarui."});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/member/history" && request.method === "GET") {
          await syncExpiredOfflinePayments(env.SUPABASE_URL,env.SUPABASE_SECRET_KEY);
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,auth=request.headers.get("authorization")||"";
          if(!base||!key||!auth.startsWith("Bearer "))return json({ok:false,error:"Silakan masuk sebagai Member."},401);
          const userResponse=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(8000)});
          if(!userResponse.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
          const user=await userResponse.json();
          if(user.banned_until&&Date.parse(user.banned_until)>Date.now())return json({ok:false,error:"Akun dinonaktifkan. Hubungi Owner SWEBE."},403);
          if(!user.email_confirmed_at)return json({ok:false,error:"Email belum diverifikasi."},403);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,registration_code,status,created_at,session_id,team_id,user_id,payment_expires_at");q.searchParams.set("user_id","eq."+user.id);q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","100");
          const [rr,sr]=await Promise.all([fetch(q,{headers:h}),fetch(new URL("/rest/v1/sessions?select=id,session_name,operational_date,starts_at&limit=500",base),{headers:h})]);
          if(!rr.ok||!sr.ok)return json({ok:false,error:"Gagal memuat riwayat Scrim Online."},502);
          const registrations=await rr.json(),sessions=await sr.json(),sessionMap=Object.fromEntries(sessions.map(x=>[x.id,x]));
          const ids=registrations.map(x=>x.id);let payments=[];
          if(ids.length){const p=new URL("/rest/v1/payment_transactions",base);p.searchParams.set("select","registration_id,amount,status,paid_at,created_at,provider,provider_reference");p.searchParams.set("registration_id","in.("+ids.join(",")+")");const pr=await fetch(p,{headers:h});if(pr.ok)payments=await pr.json();}
          const payMap=Object.fromEntries(payments.map(x=>[x.registration_id,x]));
          const oq=new URL("/rest/v1/offline_registrations",base);oq.searchParams.set("select","id,registration_code,team_name,captain_name,status,fee_amount,created_at,event_id,event_mode_id,order_id,user_id,slot_number");oq.searchParams.set("user_id","eq."+user.id);oq.searchParams.set("order","created_at.desc");oq.searchParams.set("limit","100");
          const or=await fetch(oq,{headers:h});if(!or.ok)return json({ok:false,error:"Gagal memuat riwayat Tour Offline."},502);
          const offline=await or.json(),eventIds=[...new Set(offline.map(x=>x.event_id))],modeIds=[...new Set(offline.map(x=>x.event_mode_id))],orderIds=[...new Set(offline.map(x=>x.order_id))];
          let events=[],modes=[],offlinePayments=[];
          if(eventIds.length){const u=new URL("/rest/v1/offline_events",base);u.searchParams.set("select","id,title,event_date,location");u.searchParams.set("id","in.("+eventIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)events=await r.json();}
          if(modeIds.length){const u=new URL("/rest/v1/offline_event_modes",base);u.searchParams.set("select","id,mode,whatsapp_group_url");u.searchParams.set("id","in.("+modeIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)modes=await r.json();}
          let offlineInstallments=[];if(orderIds.length){const u=new URL("/rest/v1/offline_payments",base);u.searchParams.set("select","order_id,status,total_amount,paid_at,created_at,provider_reference,invoice_code,amount,qris_payload,expires_at");u.searchParams.set("order_id","in.("+orderIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)offlinePayments=await r.json();const iu=new URL("/rest/v1/offline_payment_installments",base);iu.searchParams.set("select","id,order_id,installment_type,amount,total_amount,status,paid_at,expires_at,invoice_code,created_at,manually_confirmed_at,manually_confirmed_by");iu.searchParams.set("order_id","in.("+orderIds.join(",")+")");iu.searchParams.set("order","created_at.asc");const ir=await fetch(iu,{headers:h});if(ir.ok)offlineInstallments=await ir.json();}
          const sessionIds=[...new Set(registrations.map(x=>x.session_id))];let sessionGroups=[];if(sessionIds.length){const gu=new URL("/rest/v1/session_private_details",base);gu.searchParams.set("select","session_id,whatsapp_group_url");gu.searchParams.set("session_id","in.("+sessionIds.join(",")+")");const gr=await fetch(gu,{headers:h});if(gr.ok)sessionGroups=await gr.json();}const sessionGroupMap=Object.fromEntries(sessionGroups.map(x=>[x.session_id,x.whatsapp_group_url]));
          const installmentMap=Object.fromEntries(orderIds.map(id=>[id,offlineInstallments.filter(x=>x.order_id===id)]));const eventMap=Object.fromEntries(events.map(x=>[x.id,x])),modeMap=Object.fromEntries(modes.map(x=>[x.id,x])),offlinePayMap=Object.fromEntries(offlinePayments.map(x=>[x.order_id,x]));
          return json({ok:true,profile:{id:user.id,email:user.email,fullName:user.user_metadata?.full_name||"",whatsapp:user.user_metadata?.whatsapp||"",emailVerifiedAt:user.email_confirmed_at,createdAt:user.created_at},scrimOnline:registrations.map(x=>({...x,session:sessionMap[x.session_id]||null,whatsappGroupUrl:sessionGroupMap[x.session_id]||null,payment:payMap[x.id]||null})),offline:offline.map(x=>({...x,event:eventMap[x.event_id]||null,mode:modeMap[x.event_mode_id]?.mode||null,whatsappGroupUrl:modeMap[x.event_mode_id]?.whatsapp_group_url||null,payment:offlinePayMap[x.order_id]||null,installments:installmentMap[x.order_id]||[],slotCount:offlinePayMap[x.order_id]?.slot_count||offline.filter(y=>y.order_id===x.order_id).length}))});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/member/profile" && request.method === "PATCH") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,auth=request.headers.get("authorization")||"";
          if(!base||!key||!auth.startsWith("Bearer "))return json({ok:false,error:"Silakan masuk sebagai Member."},401);
          const userResponse=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(8000)});
          if(!userResponse.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
          const user=await userResponse.json();
          if(!user.email_confirmed_at)return json({ok:false,error:"Email belum diverifikasi."},403);
          if(user.banned_until&&Date.parse(user.banned_until)>Date.now())return json({ok:false,error:"Akun dinonaktifkan."},403);
          const body=await request.json(),fullName=String(body.fullName||"").trim(),whatsapp=String(body.whatsapp||"").trim();
          if(fullName.length<2||fullName.length>80)return json({ok:false,error:"Nama harus 2–80 karakter."},400);
          if(whatsapp.length>20|| (whatsapp&&!/^[+0-9\\s().-]{8,20}$/.test(whatsapp)))return json({ok:false,error:"Nomor WhatsApp tidak valid."},400);
          const update=await fetch(new URL("/auth/v1/user",base),{method:"PUT",headers:{apikey:key,authorization:auth,"content-type":"application/json"},body:JSON.stringify({data:{...(user.user_metadata||{}),full_name:fullName,whatsapp}}),signal:AbortSignal.timeout(8000)});
          if(!update.ok)return json({ok:false,error:"Gagal menyimpan profil Member: "+(await update.text()).slice(0,250)},502);
          const updated=await update.json();
          return json({ok:true,profile:{id:user.id,email:user.email,fullName:updated.user_metadata?.full_name||fullName,whatsapp:updated.user_metadata?.whatsapp||whatsapp}});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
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
            payUrl.searchParams.set("select","amount,created_at");
            payUrl.searchParams.set("status","eq.paid");
            const payRes = await fetch(payUrl, { headers, signal: AbortSignal.timeout(8000) });
            if (!payRes.ok) throw new Error("Gagal membaca pemasukan");
            const payments = await payRes.json();
            const offlinePayUrl=new URL("/rest/v1/offline_payments",ctx.supabaseUrl);offlinePayUrl.searchParams.set("select","amount,created_at");offlinePayUrl.searchParams.set("status","eq.paid");const offlinePayRes=await fetch(offlinePayUrl,{headers,signal:AbortSignal.timeout(8000)});if(!offlinePayRes.ok)throw new Error("Gagal membaca pemasukan Tour Offline");const offlinePayments=await offlinePayRes.json();const offlineRevenue=offlinePayments.reduce((sum,p)=>sum+Number(p.amount||0),0);const [runningOfflineEvents,closedOfflineEvents,offlineRegistrations]=await Promise.all([count("offline_events",{status:"eq.open",is_archived:"eq.false"}),count("offline_events",{status:"in.(closed,completed)",is_archived:"eq.false"}),count("offline_registrations")]);const period=["daily","weekly","monthly"].includes(url.searchParams.get("period"))?url.searchParams.get("period"):"daily";
            const shift=7*60*60*1000,localNow=new Date(Date.now()+shift),todayKey=localNow.toISOString().slice(0,10);
            const startOfWeek=key=>{const d=new Date(key+"T00:00:00Z");const day=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-day);return d.toISOString().slice(0,10);};
            const bucketKey=value=>{const d=new Date(new Date(value).getTime()+shift);const day=d.toISOString().slice(0,10);return period==="daily"?day:period==="weekly"?startOfWeek(day):day.slice(0,7);};
            const buckets=new Map();
            if(period==="daily"){for(let n=13;n>=0;n--){const d=new Date(Date.parse(todayKey+"T00:00:00Z")-n*86400000),key=d.toISOString().slice(0,10);buckets.set(key,{key,label:new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",timeZone:"UTC"}).format(d),scrim:0,offline:0,total:0});}}
            else if(period==="weekly"){const monday=startOfWeek(todayKey);for(let n=7;n>=0;n--){const d=new Date(Date.parse(monday+"T00:00:00Z")-n*7*86400000),key=d.toISOString().slice(0,10);buckets.set(key,{key,label:new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",timeZone:"UTC"}).format(d),scrim:0,offline:0,total:0});}}
            else {const ym=todayKey.slice(0,7);const [yy,mm]=ym.split("-").map(Number);for(let n=11;n>=0;n--){const d=new Date(Date.UTC(yy,mm-1-n,1)),key=d.toISOString().slice(0,7);buckets.set(key,{key,label:new Intl.DateTimeFormat("id-ID",{month:"short",year:"2-digit",timeZone:"UTC"}).format(d),scrim:0,offline:0,total:0});}}
            for(const p of payments){const key=bucketKey(p.created_at),row=buckets.get(key);if(row){row.scrim+=Number(p.amount||0);row.total+=Number(p.amount||0);}}
            for(const p of offlinePayments){const key=bucketKey(p.created_at),row=buckets.get(key);if(row){row.offline+=Number(p.amount||0);row.total+=Number(p.amount||0);}}
            const revenueSeries=[...buckets.values()];
            const revenueSummary=revenueSeries.reduce((out,row)=>({scrim:out.scrim+row.scrim,offline:out.offline+row.offline,total:out.total+row.total}),{scrim:0,offline:0,total:0});
            const auditUrl = new URL("/rest/v1/audit_logs", ctx.supabaseUrl);
            auditUrl.searchParams.set("select","id,action,target_type,created_at");
            auditUrl.searchParams.set("order","created_at.desc");
            auditUrl.searchParams.set("limit","6");
            const auditRes = await fetch(auditUrl, { headers, signal: AbortSignal.timeout(8000) });
            const activity = auditRes.ok ? await auditRes.json() : [];
            const scrimRevenue=payments.reduce((sum,p)=>sum+Number(p.amount||0),0);return json({ ok:true, stats:{ participants, activeSessions, paidPayments, revenue:scrimRevenue+offlineRevenue, scrimRevenue, offlineRevenue, offlinePaidPayments:offlinePayments.length, runningOfflineEvents, closedOfflineEvents, offlineRegistrations }, revenuePeriod:period, revenueSummary, revenueSeries, activity });
          }
          if (url.pathname === "/api/owner/participants" && request.method === "GET") {
            const q = new URL("/rest/v1/registrations", ctx.supabaseUrl);
            q.searchParams.set("select","id,registration_code,team_id,session_id,fee_amount,status,created_at");
            q.searchParams.set("order","created_at.desc");
            q.searchParams.set("limit","200");
            const r = await fetch(q,{headers,signal:AbortSignal.timeout(10000)});
            if(!r.ok){const detail=await r.text();return json({ok:false,error:"Gagal mengambil pendaftaran: "+detail.slice(0,500)},502);}
            const registrations=await r.json();
            const ids=[...new Set(registrations.map(x=>x.team_id).filter(Boolean))];
            const sessionIds=[...new Set(registrations.map(x=>x.session_id).filter(Boolean))];
            const fetchByIds=async(table,select,field,list)=>{
              if(!list.length)return [];
              const u=new URL("/rest/v1/"+table,ctx.supabaseUrl);
              u.searchParams.set("select",select);u.searchParams.set(field,"in.("+list.join(",")+")");
              const response=await fetch(u,{headers,signal:AbortSignal.timeout(10000)});
              if(!response.ok)throw new Error("Gagal mengambil data "+table);
              return response.json();
            };
            const [teams,sessions]=await Promise.all([
              fetchByIds("teams","id,team_name,captain_name,whatsapp","id",ids),
              fetchByIds("sessions","id,session_name,operational_date,starts_at","id",sessionIds)
            ]);
            const teamMap=Object.fromEntries(teams.map(x=>[x.id,x]));
            const sessionMap=Object.fromEntries(sessions.map(x=>[x.id,x]));
            return json({ok:true,participants:registrations.map(x=>({...x,team:teamMap[x.team_id]||null,session:sessionMap[x.session_id]||null}))});
          }
          if (url.pathname === "/api/owner/payments" && request.method === "GET") {
            const [txRes,offlineRes]=await Promise.all([
              fetch(new URL("/rest/v1/payment_transactions?select=id,registration_id,provider,provider_reference,amount,status,created_at,paid_at&order=created_at.desc&limit=1000",ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(12000)}),
              fetch(new URL("/rest/v1/offline_payments?select=id,order_id,provider,provider_reference,amount,total_amount,status,created_at,paid_at&order=created_at.desc&limit=1000",ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(12000)})
            ]);
            if(!txRes.ok){const detail=await txRes.text();return json({ok:false,error:"Gagal mengambil pembayaran SWEBE PAY: "+detail.slice(0,350)},502);}
            if(!offlineRes.ok){const detail=await offlineRes.text();return json({ok:false,error:"Gagal mengambil pembayaran Tour Offline: "+detail.slice(0,350)},502);}
            const [txRows,offlineRows]=await Promise.all([txRes.json(),offlineRes.json()]);
            const registrationIds=[...new Set(txRows.map(x=>x.registration_id).filter(Boolean))];
            const orderIds=[...new Set(offlineRows.map(x=>x.order_id).filter(Boolean))];
            const fetchIn=async(table,select,field,ids)=>{
              if(!ids.length)return [];
              const q=new URL("/rest/v1/"+table,ctx.supabaseUrl);q.searchParams.set("select",select);q.searchParams.set(field,"in.("+ids.join(",")+")");q.searchParams.set("limit","1000");
              const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error("Gagal mengambil detail "+table);return r.json();
            };
            const [registrations,offlineRegistrations]=await Promise.all([
              fetchIn("registrations","id,registration_code,team_id","id",registrationIds),
              fetchIn("offline_registrations","id,registration_code,team_name,captain_name,event_id,order_id","order_id",orderIds)
            ]);
            const regMap=Object.fromEntries(registrations.map(x=>[x.id,x]));
            const offlineByOrder={};for(const row of offlineRegistrations)(offlineByOrder[row.order_id]??=[]).push(row);
            const eventIds=[...new Set(offlineRegistrations.map(x=>x.event_id).filter(Boolean))];
            const events=await fetchIn("offline_events","id,event_name","id",eventIds);
            const eventMap=Object.fromEntries(events.map(x=>[x.id,x.event_name]));
            const scrim=txRows.map(x=>({...x,source:"scrim",source_label:"Scrim / FT SWEBE",code:regMap[x.registration_id]?.registration_code||"—",detail:"Pendaftaran Scrim"}));
            const offline=offlineRows.map(x=>({...x,source:"offline",source_label:"Tour Offline",code:(offlineByOrder[x.order_id]||[])[0]?.registration_code||"—",detail:eventMap[(offlineByOrder[x.order_id]||[])[0]?.event_id]||"Pendaftaran Tour Offline",amount:Number(x.total_amount??x.amount??0)}));
            const payments=[...scrim,...offline].sort((a,b)=>Date.parse(b.paid_at||b.created_at||0)-Date.parse(a.paid_at||a.created_at||0));
            const paid=payments.filter(x=>String(x.status).toLowerCase()==="paid");
            const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
            const todayPaid=paid.filter(x=>x.paid_at&&new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(x.paid_at))===today);
            return json({ok:true,payments,today:{date:today,count:todayPaid.length,total:todayPaid.reduce((n,x)=>n+Number(x.amount||0),0)},totals:{all:payments.length,paid:paid.length,pending:payments.filter(x=>x.status==="pending").length,amount:paid.reduce((n,x)=>n+Number(x.amount||0),0)},sources:{scrim:scrim.length,offline:offline.length}});
          }
          if (url.pathname === "/api/owner/members" && request.method === "GET") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Hanya Owner yang dapat mengelola Member."},403);
            const page=Math.max(1,Math.min(20,Number(url.searchParams.get("page")||1)));
            const r=await fetch(new URL("/auth/v1/admin/users?page="+page+"&per_page=100",ctx.supabaseUrl),{headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey},signal:AbortSignal.timeout(12000)});
            if(!r.ok)return json({ok:false,error:"Gagal mengambil daftar akun Member: "+(await r.text()).slice(0,350)},502);
            const payload=await r.json(),users=payload.users||[],ids=users.map(x=>x.id);
            let roles=[];
            if(ids.length){const q=new URL("/rest/v1/staff_roles",ctx.supabaseUrl);q.searchParams.set("select","user_id,role,is_active");q.searchParams.set("user_id","in.("+ids.join(",")+")");const rr=await fetch(q,{headers,signal:AbortSignal.timeout(8000)});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa peran akun."},502);roles=await rr.json();}
            const roleMap=Object.fromEntries(roles.map(x=>[x.user_id,x]));
            return json({ok:true,members:users.filter(x=>!roleMap[x.id]).map(x=>({id:x.id,email:x.email||"",fullName:x.user_metadata?.full_name||"",whatsapp:x.user_metadata?.whatsapp||"",createdAt:x.created_at||null,lastSignInAt:x.last_sign_in_at||null,emailConfirmedAt:x.email_confirmed_at||null,bannedUntil:x.banned_until||null})),page,hasMore:users.length===100});
          }
          if (url.pathname === "/api/owner/members" && request.method === "PATCH") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Hanya Owner yang dapat mengubah status Member."},403);
            const body=await request.json(),id=String(body.userId||"");
            if(!/^[0-9a-f-]{36}$/i.test(id)||typeof body.isActive!=="boolean"||id===ctx.user.id)return json({ok:false,error:"Data akun tidak valid."},400);
            const q=new URL("/auth/v1/admin/users/"+id,ctx.supabaseUrl);
            const r=await fetch(q,{method:"PUT",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({ban_duration:body.isActive?"none":"876000h"}),signal:AbortSignal.timeout(10000)});
            if(!r.ok)return json({ok:false,error:"Gagal mengubah status akun: "+(await r.text()).slice(0,350)},502);
            return json({ok:true});
          }
          if (url.pathname === "/api/owner/members/reset-password" && request.method === "POST") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Hanya Owner yang dapat mengirim reset password."},403);
            const body=await request.json(),email=String(body.email||"").trim().toLowerCase();
            if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return json({ok:false,error:"Email tidak valid."},400);
            const r=await fetch(new URL("/auth/v1/recover?redirect_to="+encodeURIComponent(new URL("/",request.url).toString()),ctx.supabaseUrl),{method:"POST",headers:{apikey:ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({email}),signal:AbortSignal.timeout(10000)});
            if(!r.ok)return json({ok:false,error:"Permintaan reset password gagal diproses."},502);
            return json({ok:true,message:"Jika email terdaftar, tautan reset password akan dikirim."});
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
          if (url.pathname === "/api/owner/website-settings/reset-data" && request.method === "POST") {
            if (ctx.staff.role !== "owner") return json({ok:false,error:"Reset data hanya dapat dilakukan Owner."},403);
            let body={};try{body=await request.json();}catch{return json({ok:false,error:"Konfirmasi reset tidak valid."},400);}
            if (body.confirmation !== "RESET SWEBE") return json({ok:false,error:"Ketik RESET SWEBE untuk mengonfirmasi."},400);
            const reset=await fetch(new URL("/rest/v1/rpc/reset_swebe_operational_data",ctx.supabaseUrl),{
              method:"POST",
              headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},
              body:"{}",
              signal:AbortSignal.timeout(20000)
            });
            if(!reset.ok){const detail=await reset.text();return json({ok:false,error:"Reset gagal. Tidak ada konfirmasi penghapusan dari database.",details:detail.slice(0,600),upstreamStatus:reset.status},502);}
            const counts=await reset.json();
            return json({ok:true,counts,message:"Data operasional berhasil direset. Event, sesi, akun, pengaturan, dan konfigurasi tetap dipertahankan."});
          }
          if (url.pathname === "/api/owner/website-settings/config" && request.method === "PUT") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Pengaturan website hanya untuk Owner."},403);
            const body=await request.json();
            const allowed=["brandName","announcementEnabled","announcementTitle","announcementText","showOffline","showScrim","showCommunity","showShop","showAbout","communityBoyolaliUrl","scrimGroupUrl","channelUrl","adminChatUrl","seoTitle","seoDescription","footerText","maintenanceEnabled","maintenanceMessage"];
            const config={};
            for(const key of allowed){const value=body[key];if(typeof value==="boolean")config[key]=value;else if(typeof value==="string"){if(value.length>2000)return json({ok:false,error:"Teks pengaturan terlalu panjang: "+key},400);config[key]=value.trim();}else return json({ok:false,error:"Nilai pengaturan tidak valid: "+key},400);}
            for(const key of ["communityBoyolaliUrl","scrimGroupUrl","channelUrl","adminChatUrl"]){if(config[key]&&!/^https:\/\//i.test(config[key]))return json({ok:false,error:"Tautan harus menggunakan HTTPS: "+key},400);}
            const table=new URL("/rest/v1/portal_settings",ctx.supabaseUrl);table.searchParams.set("on_conflict","key");
            const r=await fetch(table,{method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({key:"portal_config",value:config,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(8000)});
            if(!r.ok)return json({ok:false,error:"Gagal menyimpan konfigurasi website: "+(await r.text()).slice(0,300)},502);
            return json({ok:true,config});
          }
          if (url.pathname === "/api/owner/website-settings" && (request.method === "GET" || request.method === "PUT")) {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Pengaturan website hanya untuk Owner."},403);
            const table=new URL("/rest/v1/portal_settings",ctx.supabaseUrl);
            if(request.method==="GET"){
              table.searchParams.set("select","key,value,updated_at");table.searchParams.set("key","eq.offline_event_layout");
              const r=await fetch(table,{headers,signal:AbortSignal.timeout(8000)});
              if(!r.ok){const d=await r.text();if(/portal_settings|does not exist/i.test(d))return json({ok:true,settingsSchemaReady:false,layout:{desktop:3,mobile:3}});return json({ok:false,error:"Gagal memuat pengaturan website: "+d.slice(0,250)},502);}
              const rows=await r.json();
              const cr=await fetch(new URL("/rest/v1/portal_settings?select=value&key=eq.portal_config",ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(8000)});
              if(!cr.ok)return json({ok:false,error:"Gagal memuat konfigurasi website."},502);
              const configs=await cr.json();return json({ok:true,settingsSchemaReady:true,layout:rows[0]?.value||{desktop:3,mobile:3},config:configs[0]?.value||{}});
            }
            const body=await request.json(),desktop=body.desktop==="auto"?"auto":Number(body.desktop),mobile=body.mobile==="auto"?"auto":Number(body.mobile);
            if(!["auto",3,4,6].includes(desktop)||!["auto",1,2,3,4,5,6].includes(mobile))return json({ok:false,error:"Pilihan kolom desktop atau HP tidak valid."},400);
            const value={desktop,mobile};table.searchParams.set("on_conflict","key");
            const r=await fetch(table,{method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({key:"offline_event_layout",value,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(8000)});
            if(!r.ok)return json({ok:false,error:"Gagal menyimpan pengaturan: "+(await r.text()).slice(0,250)},502);
            return json({ok:true,settingsSchemaReady:true,layout:value});
          }
          if (url.pathname.startsWith("/api/owner/offline/") && ctx.staff.role !== "owner") return json({ok:false,error:"Fitur Tour Offline hanya dapat dikelola Owner."},403);
          if (url.pathname === "/api/owner/offline/poster" && request.method === "POST") {
            // Accept the image as a raw request body. This avoids multipart
            // parsing differences across browsers and Cloudflare Worker runtimes.
            const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
            const allowed = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
            if (!allowed[contentType]) return json({ok:false,error:"Format poster harus JPG, PNG, atau WEBP."},400);
            const declaredSize = Number(request.headers.get("content-length") || 0);
            if (declaredSize > 5*1024*1024) return json({ok:false,error:"Ukuran poster maksimal 5 MB."},413);
            const bytes = await request.arrayBuffer();
            if (bytes.byteLength < 1 || bytes.byteLength > 5*1024*1024) return json({ok:false,error:"Ukuran poster harus 1 byte sampai 5 MB."},400);
            const key = crypto.randomUUID()+"."+allowed[contentType];
            const objectUrl = new URL("/storage/v1/object/offline-posters/"+key,ctx.supabaseUrl);
            const uploaded = await fetch(objectUrl,{method:"POST",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":contentType,"x-upsert":"false"},body:bytes,signal:AbortSignal.timeout(20000)});
            if (!uploaded.ok) return json({ok:false,error:"Upload poster ke Supabase Storage gagal: "+(await uploaded.text()).slice(0,350)},502);
            const publicUrl = new URL("/storage/v1/object/public/offline-posters/"+key,ctx.supabaseUrl).toString();
            return json({ok:true,url:publicUrl,path:key},201);
          }
          if (url.pathname === "/api/owner/offline/events" && request.method === "GET") {
            await syncExpiredOfflinePayments(ctx.supabaseUrl,ctx.secretKey);
            const q=new URL("/rest/v1/offline_events",ctx.supabaseUrl);
            q.searchParams.set("select","*"); q.searchParams.set("order","created_at.desc"); q.searchParams.set("limit","100");
            const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});
            if(!r.ok){const d=await r.text();return json({ok:false,error:"Gagal memuat turnamen offline: "+d.slice(0,400)},502);}
            const events=await r.json();
            const ids=events.map(e=>e.id);
            let modes=[], registrations=[], payments=[];
            if(ids.length){
              const inIds="in.("+ids.join(",")+")";
              const [mr,rr,pr]=await Promise.all([
                fetch(new URL("/rest/v1/offline_event_modes?select=*&event_id="+encodeURIComponent(inIds),ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(10000)}),
                fetch(new URL("/rest/v1/offline_registrations?select=id,event_id,event_mode_id,status,fee_amount&event_id="+encodeURIComponent(inIds),ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(10000)}),
                fetch(new URL("/rest/v1/offline_payments?select=id,event_id,amount,status&event_id="+encodeURIComponent(inIds),ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(10000)})
              ]);
              if(!mr.ok||!rr.ok||!pr.ok)throw new Error("Gagal memuat ringkasan mode, peserta, atau pembayaran offline.");
              modes=await mr.json();registrations=await rr.json();payments=await pr.json();
            }
            return json({ok:true,events:events.map(e=>({...e,modes:modes.filter(m=>m.event_id===e.id).map(m=>({...m,registered_slots:registrations.filter(x=>x.event_mode_id===m.id&&["pending","confirmed"].includes(x.status)).length,paid_slots:registrations.filter(x=>x.event_mode_id===m.id&&x.status==="confirmed").length})),registration_count:registrations.filter(x=>x.event_id===e.id).length,paid_revenue:payments.filter(x=>x.event_id===e.id&&x.status==="paid").reduce((s,p)=>s+Number(p.total_amount||p.amount||0),0)}))});
          }
          if (url.pathname === "/api/owner/offline/events" && request.method === "POST") {
            const body=await request.json();
            const title=String(body.title||"").trim(), description=String(body.description||"").trim(), location=String(body.location||"").trim();
            const fee=Number(body.registrationFee), eventDate=String(body.eventDate||"");
            const modes=Array.isArray(body.modes)?body.modes:[];
            if(title.length<3||title.length>120||!Number.isSafeInteger(fee)||fee<1||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(eventDate)||!modes.length||modes.length>2) return json({ok:false,error:"Nama, tanggal, harga, dan minimal satu mode turnamen wajib diisi."},400);
            const normalized=[];
            for(const m of modes){
              const mode=String(m.mode||"").toUpperCase(), max=Number(m.maxSlots), multi=mode==="CS"&&!!m.allowMultiSlot, perTeam=multi?Number(m.maxSlotsPerTeam):1, link=String(m.whatsappGroupUrl||"").trim();
              if(!["BR","CS"].includes(mode)||!Number.isSafeInteger(max)||max<1||!Number.isSafeInteger(perTeam)||perTeam<1||perTeam>max||(mode==="BR"&&(m.allowMultiSlot||perTeam!==1))||(link&&(!/^https:\/\/(chat\.)?whatsapp\.com\//i.test(link)||link.length>500))) return json({ok:false,error:"Pengaturan mode, kuota, multi-slot, atau link WhatsApp tidak valid."},400);
              normalized.push({mode,max_slots:max,allow_multi_slot:multi,max_slots_per_team:perTeam,whatsapp_group_url:link||null});
            }
            if(new Set(normalized.map(x=>x.mode)).size!==normalized.length)return json({ok:false,error:"Mode turnamen tidak boleh duplikat."},400);
            const create=await fetch(new URL("/rest/v1/offline_events",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({title,description:description||null,poster_url:String(body.posterUrl||"").trim()||null,event_date:eventDate,location:location||null,registration_fee:fee,allow_dp:!!body.allowDp,status:body.status==="open"?"open":"draft",created_by:ctx.user.id}),signal:AbortSignal.timeout(10000)});
            if(!create.ok){const d=await create.text();return json({ok:false,error:"Gagal membuat turnamen: "+d.slice(0,500)},502);}
            const event=(await create.json())[0];
            const modeCreate=await fetch(new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(normalized.map(m=>({...m,event_id:event.id}))),signal:AbortSignal.timeout(10000)});
            if(!modeCreate.ok){const d=await modeCreate.text();await fetch(new URL("/rest/v1/offline_events?id=eq."+event.id,ctx.supabaseUrl),{method:"DELETE",headers});return json({ok:false,error:"Turnamen dibuat tetapi pengaturan mode gagal disimpan: "+d.slice(0,400)},502);}
            return json({ok:true,event,modes:await modeCreate.json()},201);
          }
          if (url.pathname === "/api/owner/offline/events" && request.method === "PATCH") {
            const body=await request.json(), id=String(body.id||"");
            if(!/^[0-9a-f-]{36}$/i.test(id))return json({ok:false,error:"ID turnamen tidak valid."},400);
            const patch={};
            if(body.title!==undefined)patch.title=String(body.title).trim();
            if(body.description!==undefined)patch.description=String(body.description).trim()||null;
            if(body.posterUrl!==undefined)patch.poster_url=String(body.posterUrl).trim()||null;
            if(body.eventDate!==undefined)patch.event_date=body.eventDate;
            if(body.location!==undefined)patch.location=String(body.location).trim()||null;
            if(body.registrationFee!==undefined){const n=Number(body.registrationFee);if(!Number.isSafeInteger(n)||n<1)return json({ok:false,error:"Harga pendaftaran tidak valid."},400);patch.registration_fee=n;}
            if(body.allowDp!==undefined)patch.allow_dp=!!body.allowDp;
            if(body.status!==undefined&&!["draft","open","closed","completed","cancelled"].includes(body.status))return json({ok:false,error:"Status turnamen tidak valid."},400);else if(body.status!==undefined)patch.status=body.status;
            if(body.homepageVisible!==undefined)patch.is_homepage_visible=!!body.homepageVisible;
            if(body.archived!==undefined)patch.is_archived=!!body.archived;
            if(body.archived===true)patch.is_homepage_visible=false;
            if(Object.keys(patch).length){const u=new URL("/rest/v1/offline_events",ctx.supabaseUrl);u.searchParams.set("id","eq."+id);const r=await fetch(u,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(patch),signal:AbortSignal.timeout(10000)});if(!r.ok)return json({ok:false,error:"Gagal memperbarui turnamen: "+(await r.text()).slice(0,400)},502);}
            if(Array.isArray(body.modes)){
              const existingUrl=new URL("/rest/v1/offline_registrations",ctx.supabaseUrl);existingUrl.searchParams.set("select","event_mode_id");existingUrl.searchParams.set("event_id","eq."+id);existingUrl.searchParams.set("limit","1");
              const er=await fetch(existingUrl,{headers,signal:AbortSignal.timeout(8000)});if(!er.ok)return json({ok:false,error:"Gagal memeriksa pendaftar sebelum mengubah mode."},502);
              const hasRegistrations=(await er.json()).length>0;
              const currentUrl=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);currentUrl.searchParams.set("select","id,mode");currentUrl.searchParams.set("event_id","eq."+id);
              const cr=await fetch(currentUrl,{headers,signal:AbortSignal.timeout(8000)});if(!cr.ok)return json({ok:false,error:"Gagal membaca mode turnamen."},502);
              const current=await cr.json();
              for(const m of body.modes){
                const mode=String(m.mode||"").toUpperCase(),max=Number(m.maxSlots),multi=mode==="CS"&&!!m.allowMultiSlot,per=multi?Number(m.maxSlotsPerTeam):1,link=String(m.whatsappGroupUrl||"").trim();
                if(!["BR","CS"].includes(mode)||!Number.isSafeInteger(max)||max<1||!Number.isSafeInteger(per)||per<1||per>max||(mode==="BR"&&(m.allowMultiSlot||per!==1))||(link&&(!/^https:\/\/(chat\.)?whatsapp\.com\//i.test(link)||link.length>500)))return json({ok:false,error:"Pengaturan mode tidak valid."},400);
                const old=current.find(x=>x.mode===mode);
                if(old){const u=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);u.searchParams.set("id","eq."+old.id);const r=await fetch(u,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({max_slots:max,allow_multi_slot:multi,max_slots_per_team:per,whatsapp_group_url:link||null}),signal:AbortSignal.timeout(8000)});if(!r.ok)return json({ok:false,error:"Gagal memperbarui mode: "+(await r.text()).slice(0,300)},502);}
                else {if(hasRegistrations)return json({ok:false,error:"Mode baru tidak dapat ditambahkan setelah pendaftaran dimulai."},409);const r=await fetch(new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({event_id:id,mode,max_slots:max,allow_multi_slot:multi,max_slots_per_team:per,whatsapp_group_url:link||null}),signal:AbortSignal.timeout(8000)});if(!r.ok)return json({ok:false,error:"Gagal menambahkan mode."},502);}
              }
              const removed=current.filter(x=>!body.modes.some(m=>String(m.mode).toUpperCase()===x.mode));
              if(removed.length&&hasRegistrations)return json({ok:false,error:"Mode yang sudah memiliki pendaftar tidak dapat dihapus."},409);
              for(const old of removed){const u=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);u.searchParams.set("id","eq."+old.id);await fetch(u,{method:"DELETE",headers});}
            }
            return json({ok:true});
          }
          if (url.pathname === "/api/owner/offline/registrations" && request.method === "GET") {
             await syncExpiredOfflinePayments(ctx.supabaseUrl,ctx.secretKey);
            const q=new URL("/rest/v1/offline_registrations",ctx.supabaseUrl);q.searchParams.set("select","*");q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","500");
            if(url.searchParams.get("eventId"))q.searchParams.set("event_id","eq."+url.searchParams.get("eventId"));
            if(url.searchParams.get("mode"))q.searchParams.set("event_mode_id","eq."+url.searchParams.get("mode"));
            const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)return json({ok:false,error:"Gagal memuat data peserta offline: "+(await r.text()).slice(0,400)},502);
            const rows=await r.json();
            const modeIds=[...new Set(rows.map(x=>x.event_mode_id))],paymentOrders=[...new Set(rows.map(x=>x.order_id))];
            let modes=[],payments=[];
            if(modeIds.length){const u=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);u.searchParams.set("select","id,mode");u.searchParams.set("id","in.("+modeIds.join(",")+")");const z=await fetch(u,{headers});if(z.ok)modes=await z.json();}
            if(paymentOrders.length){const u=new URL("/rest/v1/offline_payments",ctx.supabaseUrl);u.searchParams.set("select","order_id,status,amount,total_amount,provider_reference,invoice_code,paid_at");u.searchParams.set("order_id","in.("+paymentOrders.join(",")+")");const z=await fetch(u,{headers});if(z.ok)payments=await z.json();}
            const modeMap=Object.fromEntries(modes.map(x=>[x.id,x.mode])),payMap=Object.fromEntries(payments.map(x=>[x.order_id,x]));
            return json({ok:true,registrations:rows.map(x=>({...x,mode:modeMap[x.event_mode_id]||"—",payment:payMap[x.order_id]||null}))});
          }
          if (url.pathname === "/api/owner/offline/payments" && request.method === "GET") {
             await syncExpiredOfflinePayments(ctx.supabaseUrl,ctx.secretKey);
            const q=new URL("/rest/v1/offline_payments",ctx.supabaseUrl);q.searchParams.set("select","*");q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","500");
            if(url.searchParams.get("eventId"))q.searchParams.set("event_id","eq."+url.searchParams.get("eventId"));
            const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)return json({ok:false,error:"Gagal memuat pembayaran offline: "+(await r.text()).slice(0,400)},502);
            const payments=await r.json();const ids=payments.map(x=>x.order_id).filter(Boolean);let installments=[];if(ids.length){const iu=new URL("/rest/v1/offline_payment_installments",ctx.supabaseUrl);iu.searchParams.set("select","*");iu.searchParams.set("order_id","in.("+[...new Set(ids)].join(",")+")");iu.searchParams.set("order","created_at.desc");const ir=await fetch(iu,{headers,signal:AbortSignal.timeout(10000)});if(!ir.ok)return json({ok:false,error:"Gagal memuat riwayat DP/pelunasan."},502);installments=await ir.json();}return json({ok:true,payments,installments});
          }
          if (url.pathname === "/api/owner/offline/payments/manual-confirm" && request.method === "POST") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Konfirmasi pembayaran manual hanya dapat dilakukan Owner."},403);
            const body=await request.json().catch(()=>({}));
            const installmentId=String(body.installmentId||"");
            if(installmentId){
              if(!/^[0-9a-f-]{36}$/i.test(installmentId))return json({ok:false,error:"ID cicilan tidak valid."},400);
              const confirmed=await fetch(new URL("/rest/v1/rpc/owner_confirm_offline_installment",ctx.supabaseUrl),{method:"POST",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({p_installment_id:installmentId,p_owner_user_id:ctx.user.id}),signal:AbortSignal.timeout(12000)});
              if(!confirmed.ok)return json({ok:false,error:"Konfirmasi DP/pelunasan gagal: "+(await confirmed.text()).replace(/[{}"]/g," ").slice(0,450)},confirmed.status===400?409:502);
              return json({ok:true,result:await confirmed.json(),message:"Pembayaran bertahap berhasil dikonfirmasi manual."});
            }
            const orderId=String(body.orderId||"");
            if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"ID invoice tidak valid."},400);
            const confirmed=await fetch(new URL("/rest/v1/rpc/owner_confirm_offline_payment",ctx.supabaseUrl),{
              method:"POST",
              headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},
              body:JSON.stringify({p_order_id:orderId,p_owner_user_id:ctx.user.id}),
              signal:AbortSignal.timeout(12000)
            });
            if(!confirmed.ok){
              const detail=await confirmed.text();
              return json({ok:false,error:"Konfirmasi manual gagal: "+detail.replace(/[{}"]/g," ").slice(0,500)},confirmed.status===400?409:502);
            }
            return json({ok:true,result:await confirmed.json(),message:"Pembayaran berhasil dikonfirmasi secara manual."});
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

      if (url.pathname === "/api/webhooks/swebe-pay" && request.method === "POST") {
        try {
          if (!env.SWEBE_PAY_WEBHOOK_SECRET) return json({ ok:false, error:"Webhook secret belum dikonfigurasi." },503);
          const rawBody = await request.text();
          const supplied = request.headers.get("x-swebe-signature") || "";
          const match = supplied.match(/^sha256=([a-f0-9]{64})$/i);
          if (!match) return json({ ok:false, error:"Signature webhook tidak valid." },401);
          const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SWEBE_PAY_WEBHOOK_SECRET), { name:"HMAC", hash:"SHA-256" }, false, ["verify"]);
          const signatureBytes = Uint8Array.from(match[1].match(/.{2}/g), x => parseInt(x,16));
          const valid = await crypto.subtle.verify("HMAC", key, signatureBytes, new TextEncoder().encode(rawBody));
          if (!valid) return json({ ok:false, error:"Verifikasi signature gagal." },401);
          const event = JSON.parse(rawBody);
          if (event.type === "webhook.test" && event.data?.test === true) {
            return json({ ok:true, test:true, message:"Signature webhook valid; FT SWEBE menerima event uji tanpa mengubah transaksi." });
          }
          if (event.type !== "payment.paid" || !event.data?.id || event.data.status !== "PAID" || event.data.currency !== "IDR") {
            return json({ok:false,error:"Format event pembayaran tidak didukung."},422);
          }
          const amount = Number(event.data.amount), totalAmount = Number(event.data.total_amount), uniqueCode = Number(event.data.unique_code);
          if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(totalAmount) || !Number.isSafeInteger(uniqueCode) || amount < 1 || uniqueCode < 0 || uniqueCode > 200 || totalAmount !== amount + uniqueCode) {
            return json({ ok:false, error:"Nominal pembayaran tidak konsisten." },422);
          }
          const supabaseUrl = env.SUPABASE_URL, secretKey = env.SUPABASE_SECRET_KEY;
          if (!supabaseUrl || !secretKey) return json({ ok:false, error:"Konfigurasi database belum tersedia." },503);
          const headers = { apikey:secretKey, authorization:"Bearer "+secretKey, "content-type":"application/json" };
          const installmentUrl=new URL("/rest/v1/offline_payment_installments",supabaseUrl);
          installmentUrl.searchParams.set("select","id,order_id,amount,total_amount,status");
          installmentUrl.searchParams.set("provider","eq.swebe_pay");
          installmentUrl.searchParams.set("provider_reference","eq."+String(event.data.id));
          installmentUrl.searchParams.set("limit","2");
          const ir=await fetch(installmentUrl,{headers,signal:AbortSignal.timeout(10000)});
          if(!ir.ok)return json({ok:false,error:"Gagal mencari cicilan Tour Offline."},502);
          const installmentRows=await ir.json();
          if(installmentRows.length>1)return json({ok:false,error:"Referensi cicilan tidak unik."},409);
          if(installmentRows.length===1){
            const installment=installmentRows[0];
            if(Number(installment.amount)!==amount||Number(installment.total_amount)!==totalAmount)return json({ok:false,error:"Nominal cicilan tidak cocok."},409);
            const paidAt=Number.isNaN(Date.parse(event.data.paid_at))?new Date().toISOString():new Date(event.data.paid_at).toISOString();
            const settled=await fetch(new URL("/rest/v1/rpc/settle_offline_installment",supabaseUrl),{method:"POST",headers,body:JSON.stringify({p_installment_id:installment.id,p_paid_at:paidAt,p_owner_user_id:null}),signal:AbortSignal.timeout(12000)});
            if(!settled.ok)return json({ok:false,error:"Cicilan diterima gateway tetapi gagal dicatat: "+(await settled.text()).slice(0,300)},502);
            return json({ok:true,paid:true,order_id:installment.order_id,type:"offline_installment",result:await settled.json()});
          }
          const offlineUrl=new URL("/rest/v1/offline_payments",supabaseUrl);
          offlineUrl.searchParams.set("select","id,order_id,amount,total_amount,status");offlineUrl.searchParams.set("provider","eq.swebe_pay");offlineUrl.searchParams.set("provider_reference","eq."+String(event.data.id));offlineUrl.searchParams.set("limit","2");
          const ofr=await fetch(offlineUrl,{headers,signal:AbortSignal.timeout(10000)});if(!ofr.ok)return json({ok:false,error:"Gagal mencari pembayaran Tour Offline."},502);
          const offlineRows=await ofr.json();if(offlineRows.length>1)return json({ok:false,error:"Referensi pembayaran offline tidak unik."},409);
          if(offlineRows.length===1){
            const o=offlineRows[0];if(Number(o.amount)!==amount||Number(o.total_amount)!==totalAmount)return json({ok:false,error:"Nominal invoice offline tidak cocok (amount/total_amount)."},409);
            if(!["pending","paid","expired"].includes(o.status))return json({ok:false,error:"Status pesanan offline tidak valid."},409);
            const paidAt=Number.isNaN(Date.parse(event.data.paid_at))?new Date().toISOString():new Date(event.data.paid_at).toISOString();
            if(o.status!=="paid"){const p=new URL("/rest/v1/offline_payments",supabaseUrl);p.searchParams.set("id","eq."+o.id);p.searchParams.set("status","in.(pending,expired)");const pr=await fetch(p,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"paid",paid_at:paidAt})});if(!pr.ok)return json({ok:false,error:"Gagal menandai pembayaran offline lunas."},502);if(!(await pr.json()).length)return json({ok:false,error:"Status pembayaran berubah."},409);}
            const r=new URL("/rest/v1/offline_registrations",supabaseUrl);r.searchParams.set("order_id","eq."+o.order_id);r.searchParams.set("status","in.(pending,expired)");const cr=await fetch(r,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"confirmed"})});if(!cr.ok)return json({ok:false,error:"Pembayaran offline tercatat tetapi konfirmasi slot gagal."},502);
            if(!(await cr.json()).length){const v=new URL("/rest/v1/offline_registrations",supabaseUrl);v.searchParams.set("select","id,status");v.searchParams.set("order_id","eq."+o.order_id);const vr=await fetch(v,{headers});const rows=vr.ok?await vr.json():[];if(!rows.length||rows.some(x=>x.status!=="confirmed"))return json({ok:false,error:"Konfirmasi slot offline belum lengkap."},502);}
            return json({ok:true,paid:true,order_id:o.order_id,type:"offline"});
          }
          const txUrl = new URL("/rest/v1/payment_transactions",supabaseUrl);
          txUrl.searchParams.set("select","id,registration_id,amount,status");
          txUrl.searchParams.set("provider","eq.swebe_pay");
          txUrl.searchParams.set("provider_reference","eq."+String(event.data.id));
          txUrl.searchParams.set("limit","2");
          const txResponse = await fetch(txUrl,{headers,signal:AbortSignal.timeout(10000)});
          if (!txResponse.ok) return json({ok:false,error:"Gagal mencari transaksi FT SWEBE."},502);
          const transactions = await txResponse.json();
          if (transactions.length !== 1) return json({ok:false,error:"Transaksi gateway tidak ditemukan atau tidak unik."},404);
          const tx = transactions[0];
          if (Number(tx.amount) !== amount) return json({ok:false,error:"Nominal dasar invoice tidak cocok."},409);
          if (!["pending","paid"].includes(tx.status)) return json({ok:false,error:"Transaksi FT SWEBE bukan berstatus pending atau paid."},409);
          const paidAt = Number.isNaN(Date.parse(event.data.paid_at)) ? new Date().toISOString() : new Date(event.data.paid_at).toISOString();
          if (tx.status === "pending") {
            const patchUrl = new URL("/rest/v1/payment_transactions",supabaseUrl);
            patchUrl.searchParams.set("id","eq."+tx.id);
            patchUrl.searchParams.set("status","eq.pending");
            const patch = await fetch(patchUrl,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"paid",paid_at:paidAt}),signal:AbortSignal.timeout(10000)});
            if (!patch.ok) return json({ok:false,error:"Gagal memperbarui status pembayaran."},502);
            const updated = await patch.json();
            if (!updated.length) return json({ok:false,error:"Status transaksi berubah; perlu pemeriksaan ulang."},409);
          }
          // Confirm the registration directly through PostgREST. This avoids
          // depending on a cached RPC signature; the service role must have
          // UPDATE permission on public.registrations.
          const registrationUrl = new URL("/rest/v1/registrations",supabaseUrl);
          registrationUrl.searchParams.set("id","eq."+tx.registration_id);
          registrationUrl.searchParams.set("status","in.(pending,confirmed)");
          const registrationPatch = await fetch(registrationUrl,{
            method:"PATCH",
            headers:{...headers,Prefer:"return=representation"},
            body:JSON.stringify({status:"confirmed"}),
            signal:AbortSignal.timeout(10000)
          });
          if (!registrationPatch.ok) {
            const dbError = (await registrationPatch.text()).slice(0,1200);
            return json({ok:false,error:"Pembayaran tercatat tetapi konfirmasi pendaftaran gagal.",database_status:registrationPatch.status,database_error:dbError||"Tidak ada detail dari database."},502);
          }
          const confirmedRows = await registrationPatch.json();
          if (!confirmedRows.length) {
            const checkUrl = new URL("/rest/v1/registrations",supabaseUrl);
            checkUrl.searchParams.set("select","id,status");
            checkUrl.searchParams.set("id","eq."+tx.registration_id);
            checkUrl.searchParams.set("limit","1");
            const checkResponse = await fetch(checkUrl,{headers,signal:AbortSignal.timeout(8000)});
            const currentRows = checkResponse.ok ? await checkResponse.json() : [];
            if (currentRows[0]?.status !== "confirmed") {
              return json({ok:false,error:"Pembayaran tercatat tetapi pendaftaran tidak ditemukan atau belum terkonfirmasi.",database_status:404},404);
            }
          }
          return json({ok:true,paid:true,registration_id:tx.registration_id});
        } catch (error) {
          return json({ok:false,error:String(error?.message||"Webhook gagal diproses.")},500);
        }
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
          if (user.banned_until && Date.parse(user.banned_until) > Date.now()) return json({ ok:false, error:"Akun dinonaktifkan. Hubungi Owner SWEBE." },403);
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
      const syncExpiredOfflinePayments = async (base,key) => {
        const headers={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
        const q=new URL("/rest/v1/offline_payments",base);
        q.searchParams.set("select","id,order_id,expires_at,status");
        q.searchParams.set("status","in.(pending,expired)");
        q.searchParams.set("expires_at","lte."+new Date().toISOString());
        q.searchParams.set("limit","500");
        const response=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw new Error("Gagal memeriksa invoice Tour Offline yang kedaluwarsa.");
        const rows=await response.json();
        for(const payment of rows){
          const expiry=Date.parse(payment.expires_at||"");
          if(!Number.isFinite(expiry)||expiry>Date.now())continue;
          if(payment.status==="pending"){
            const patch=new URL("/rest/v1/offline_payments",base);
            patch.searchParams.set("id","eq."+payment.id);
            patch.searchParams.set("status","eq.pending");
            const updated=await fetch(patch,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({status:"expired"}),signal:AbortSignal.timeout(10000)});
            if(!updated.ok)throw new Error("Gagal memperbarui status invoice kedaluwarsa.");
          }
          // Release capacity immediately when the invoice expires.
          // The payment's amount reservation/reconciliation remains a separate process.
          // A verified late PAID webhook or owner manual confirmation can restore it,
          // subject to the capacity check in owner_confirm_offline_payment.
          const registrations=new URL("/rest/v1/offline_registrations",base);
          registrations.searchParams.set("order_id","eq."+payment.order_id);
          registrations.searchParams.set("status","eq.pending");
          const released=await fetch(registrations,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({status:"expired"}),signal:AbortSignal.timeout(10000)});
          if(!released.ok)throw new Error("Invoice expired, tetapi status slot gagal diperbarui.");
        }
        return rows.length;
      };

      if (url.pathname === "/api/public/portal-settings" && request.method === "GET") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY;if(!base||!key)return json({ok:false,error:"Server belum dikonfigurasi."},503);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const u=new URL("/rest/v1/portal_settings",base);u.searchParams.set("select","value");u.searchParams.set("key","eq.portal_config");
          const r=await fetch(u,{headers:h,signal:AbortSignal.timeout(8000)});if(!r.ok)return json({ok:false,error:"Gagal memuat konfigurasi portal."},502);
          const rows=await r.json();return json({ok:true,config:rows[0]?.value||{}});
        } catch(e){return json({ok:false,error:"Konfigurasi portal tidak tersedia."},502);}
      }
      if (url.pathname === "/api/public/offline/events" && request.method === "GET") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY;if(!base||!key)return json({ok:false,error:"Server belum dikonfigurasi."},503);
          await syncExpiredOfflinePayments(base,key);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const makeEventUrl=(withVisibility)=>{const u=new URL("/rest/v1/offline_events",base);u.searchParams.set("select",withVisibility?"id,title,description,poster_url,event_date,location,registration_fee,status,allow_dp,is_homepage_visible,is_archived":"id,title,description,poster_url,event_date,location,registration_fee,status,allow_dp");u.searchParams.set("status","eq.open");u.searchParams.set("event_date","gte."+new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));if(withVisibility){u.searchParams.set("is_homepage_visible","eq.true");u.searchParams.set("is_archived","eq.false");}u.searchParams.set("order","event_date.asc");return u;};
          let er=await fetch(makeEventUrl(true),{headers:h});let supportsVisibility=true;
          if(!er.ok){const detail=await er.clone().text();if(/is_homepage_visible|is_archived|column .* does not exist/i.test(detail)){supportsVisibility=false;er=await fetch(makeEventUrl(false),{headers:h});}}
          if(!er.ok)return json({ok:false,error:"Gagal memuat turnamen."},502);
          const events=await er.json(),ids=events.map(x=>x.id);let modes=[],regs=[];
          if(ids.length){const filter="in.("+ids.join(",")+")";const [mr,rr]=await Promise.all([fetch(new URL("/rest/v1/offline_event_modes?select=id,event_id,mode,max_slots,allow_multi_slot,max_slots_per_team&event_id="+encodeURIComponent(filter),base),{headers:h}),fetch(new URL("/rest/v1/offline_registrations?select=event_mode_id,status&event_id="+encodeURIComponent(filter),base),{headers:h})]);if(!mr.ok||!rr.ok)return json({ok:false,error:"Gagal memuat kuota."},502);modes=await mr.json();regs=await rr.json();}
          const layoutUrl=new URL("/rest/v1/portal_settings",base);layoutUrl.searchParams.set("select","key,value");layoutUrl.searchParams.set("key","eq.offline_event_layout");
          const lr=await fetch(layoutUrl,{headers:h});let layout={desktop:3,mobile:3};
          if(lr.ok){const rows=await lr.json();if(rows[0]?.value)layout={...layout,...rows[0].value};}

          return json({ok:true,layout,settingsSchemaReady:supportsVisibility,events:events.map(e=>({...e,modes:modes.filter(m=>m.event_id===e.id).map(m=>{const used=regs.filter(r=>r.event_mode_id===m.id&&["pending","confirmed"].includes(r.status)).length;return {...m,registered_slots:used,remaining_slots:Math.max(0,m.max_slots-used)};})}))});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/public/offline/register" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY;if(!base||!key||!env.SWEBE_PAY_API_KEY)return json({ok:false,error:"Konfigurasi pembayaran belum lengkap."},503);
          const b=await request.json(),eventId=String(b.eventId||""),modeId=String(b.modeId||""),team=String(b.teamName||"").trim(),captain=String(b.captainName||"").trim(),wa=String(b.whatsapp||"").trim().replace(/[^0-9+]/g,""),slots=Number(b.slots||1),paymentMethod=String(b.paymentMethod||"qris_all_payment"),paymentPlan=String(b.paymentPlan||"full");
          if(!["qris_all_payment","dana_app"].includes(paymentMethod)||!["full","dp"].includes(paymentPlan))return json({ok:false,error:"Metode atau skema pembayaran tidak valid."},400);if(!/^[0-9a-f-]{36}$/i.test(eventId)||!/^[0-9a-f-]{36}$/i.test(modeId)||team.length<2||team.length>60||captain.length<2||captain.length>60||wa.replace(/\D/g,"").length<9||wa.length>20||!Number.isSafeInteger(slots)||slots<1||slots>30)return json({ok:false,error:"Periksa data tim dan jumlah slot."},400);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};const eventCheckUrl=new URL("/rest/v1/offline_events",base);eventCheckUrl.searchParams.set("select","id,status,event_date,allow_dp,is_homepage_visible,is_archived");eventCheckUrl.searchParams.set("id","eq."+eventId);eventCheckUrl.searchParams.set("limit","1");const eventCheckRes=await fetch(eventCheckUrl,{headers:h,signal:AbortSignal.timeout(8000)});if(!eventCheckRes.ok)return json({ok:false,error:"Gagal memeriksa status turnamen."},502);const eventCheck=(await eventCheckRes.json())[0];const jakartaToday=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());if(!eventCheck||eventCheck.status!=="open"||eventCheck.event_date<jakartaToday||eventCheck.is_homepage_visible===false||eventCheck.is_archived===true)return json({ok:false,error:"Pendaftaran turnamen ini sudah ditutup."},409);if(paymentPlan==="dp"&&eventCheck.allow_dp!==true)return json({ok:false,error:"Pembayaran DP tidak diaktifkan untuk turnamen ini."},409);let userId=null;const auth=request.headers.get("authorization")||"";
          if(auth.startsWith("Bearer ")){const u=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth}});if(!u.ok)return json({ok:false,error:"Sesi login tidak valid."},401);userId=(await u.json()).id;}
          let accessCode=null,accessHash=null;
          if(!userId){
            const supplied=String(b.guestAccessCode||"").trim().toUpperCase();
            if(supplied){
              if(!/^[A-F0-9]{18,24}$/.test(supplied))return json({ok:false,error:"Kode akses Guest tidak valid."},400);
              accessCode=supplied;accessHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessCode))),x=>x.toString(16).padStart(2,"0")).join("");
              const [a1,a2]=await Promise.all([fetch(new URL("/rest/v1/registrations?select=id&guest_code_hash=eq."+accessHash+"&limit=1",base),{headers:h}),fetch(new URL("/rest/v1/offline_payments?select=order_id&access_code_hash=eq."+accessHash+"&limit=1",base),{headers:h})]);
              if(!a1.ok||!a2.ok)return json({ok:false,error:"Gagal memvalidasi kode Guest."},502);
              if(!(await a1.json()).length&&!(await a2.json()).length)return json({ok:false,error:"Kode akses Guest belum terdaftar."},403);
            }else{accessCode=Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();accessHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessCode))),x=>x.toString(16).padStart(2,"0")).join("");}
          }
          const reserve=await fetch(new URL("/rest/v1/rpc/create_offline_order",base),{method:"POST",headers:h,body:JSON.stringify({p_event_id:eventId,p_event_mode_id:modeId,p_team_name:team,p_captain_name:captain,p_whatsapp:wa,p_slot_count:slots,p_user_id:userId,p_access_code_hash:accessHash})});
          if(!reserve.ok)return json({ok:false,error:"Pendaftaran gagal: "+(await reserve.text()).slice(0,350)},409);
          const order=await reserve.json();
          let gateway;try{const g=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:paymentPlan==="dp"?Math.ceil((order.amount*slots)/2):order.amount*slots,description:"TOUR OFFLINE "+(paymentPlan==="dp"?"DP 50%":"LUNAS")+" - "+team+" - "+slots+" SLOT",idempotency_key:"offline-"+order.order_id+(paymentPlan==="dp"?"-dp":""),payment_method:paymentMethod}),signal:AbortSignal.timeout(15000)});gateway=await g.json();if(!g.ok||!gateway.payment||!gateway.qris_payload)throw new Error(gateway.error||"Gateway gagal membuat QRIS.");}catch(e){const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("order_id","eq."+order.order_id);await fetch(p,{method:"PATCH",headers:h,body:JSON.stringify({status:"failed"})});const r=new URL("/rest/v1/offline_registrations",base);r.searchParams.set("order_id","eq."+order.order_id);await fetch(r,{method:"PATCH",headers:h,body:JSON.stringify({status:"cancelled"})});return json({ok:false,error:"Invoice gagal dibuat: "+e.message},502);}
          const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("order_id","eq."+order.order_id);
          if(paymentPlan==="dp"){
            const ir=await fetch(new URL("/rest/v1/offline_payment_installments",base),{method:"POST",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({order_id:order.order_id,event_id:eventId,installment_type:"dp",amount:gateway.payment.amount,total_amount:gateway.payment.total_amount,payment_method:paymentMethod,provider:"swebe_pay",provider_reference:gateway.payment.id,invoice_code:gateway.payment.invoice,qris_payload:gateway.qris_payload,expires_at:gateway.payment.expires_at,status:"pending"}),signal:AbortSignal.timeout(10000)});
            if(!ir.ok)return json({ok:false,error:"Invoice DP dibuat tetapi gagal disimpan: "+(await ir.text()).slice(0,300)},502);
          }else{
            const saved=await fetch(p,{method:"PATCH",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({provider_reference:gateway.payment.id,invoice_code:gateway.payment.invoice,amount:gateway.payment.amount,total_amount:gateway.payment.total_amount,qris_payload:gateway.qris_payload,expires_at:gateway.payment.expires_at})});if(!saved.ok)return json({ok:false,error:"Invoice dibuat tetapi gagal disimpan ke pesanan. Hubungi admin."},502);
          }
          const rr=new URL("/rest/v1/offline_registrations",base);rr.searchParams.set("select","registration_code,slot_number");rr.searchParams.set("order_id","eq."+order.order_id);rr.searchParams.set("order","slot_number.asc");const registrations=await (await fetch(rr,{headers:h})).json();
          return json({ok:true,order:{id:order.order_id,teamName:team,slots,registrations,accessCode,member:!!userId},invoice:{id:gateway.payment.id,invoice:gateway.payment.invoice,amount:gateway.payment.amount,uniqueCode:gateway.payment.unique_code,totalAmount:gateway.payment.total_amount,expiresAt:gateway.payment.expires_at,qrisPayload:gateway.qris_payload,paymentMethod,paymentPlan}},201);
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/public/offline/payment-status" && request.method === "GET") {
        try{
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,orderId=url.searchParams.get("orderId")||"",guest=url.searchParams.get("guestCode")||"";if(!base||!key||!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"},p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("select","order_id,event_mode_id,status,slot_count,access_code_hash");p.searchParams.set("order_id","eq."+orderId);p.searchParams.set("limit","1");
          const pr=await fetch(p,{headers:h});if(!pr.ok)return json({ok:false,error:"Gagal memeriksa pembayaran."},502);const payment=(await pr.json())[0];if(!payment)return json({ok:false,error:"Pesanan tidak ditemukan."},404);
          let authorized=false;const auth=request.headers.get("authorization")||"";if(auth.startsWith("Bearer ")){const u=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth}});if(u.ok){const user=await u.json(),r=new URL("/rest/v1/offline_registrations",base);r.searchParams.set("select","user_id");r.searchParams.set("order_id","eq."+orderId);r.searchParams.set("limit","1");const rows=await (await fetch(r,{headers:h})).json();authorized=rows[0]?.user_id===user.id;}}
          if(!authorized&&guest&&payment.access_code_hash){const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(guest.toUpperCase()))),x=>x.toString(16).padStart(2,"0")).join("");authorized=hash===payment.access_code_hash;}if(!authorized)return json({ok:false,error:"Akses pesanan ditolak."},403);
          const il=new URL("/rest/v1/offline_payment_installments",base);il.searchParams.set("select","id,installment_type,amount,total_amount,status,paid_at,expires_at,provider_reference,invoice_code,qris_payload");il.searchParams.set("order_id","eq."+orderId);il.searchParams.set("order","created_at.asc");
          const ilr=await fetch(il,{headers:h});if(!ilr.ok)return json({ok:false,error:"Gagal membaca riwayat cicilan."},502);const installments=await ilr.json();
          let paidAmount=0,totalAmount=0,latestPending=null;
          if(installments.length){const rr=new URL("/rest/v1/offline_registrations",base);rr.searchParams.set("select","fee_amount");rr.searchParams.set("order_id","eq."+orderId);const rrr=await fetch(rr,{headers:h});if(!rrr.ok)return json({ok:false,error:"Gagal menghitung total biaya."},502);totalAmount=(await rrr.json()).reduce((s,x)=>s+Number(x.fee_amount||0),0);paidAmount=installments.filter(x=>x.status==="paid").reduce((s,x)=>s+Number(x.amount||0),0);latestPending=[...installments].reverse().find(x=>x.status==="pending")||null;}
          let mode=null,group=null;if(payment.status==="paid"){const m=new URL("/rest/v1/offline_event_modes",base);m.searchParams.set("select","mode,whatsapp_group_url");m.searchParams.set("id","eq."+payment.event_mode_id);const rows=await (await fetch(m,{headers:h})).json();mode=rows[0]?.mode||null;group=rows[0]?.whatsapp_group_url||null;}
          const r=new URL("/rest/v1/offline_registrations",base);r.searchParams.set("select","registration_code,slot_number,status,team_name");r.searchParams.set("order_id","eq."+orderId);r.searchParams.set("order","slot_number.asc");const registrations=await (await fetch(r,{headers:h})).json();
          return json({ok:true,paid:payment.status==="paid"||(installments.length>0&&paidAmount>=totalAmount),status:installments.length?(paidAmount>=totalAmount?"paid":paidAmount>0?"dp":"pending"):payment.status,paymentStatus:installments.length?(paidAmount>=totalAmount?"LUNAS":paidAmount>0?"DP · BELUM LUNAS":"BELUM BAYAR"):payment.status,paidAmount,totalAmount,remainingAmount:Math.max(0,totalAmount-paidAmount),installments,mode,whatsappGroupUrl:payment.status==="paid"||paidAmount>=totalAmount?group:null,registrations});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/public/payment-status" && request.method === "GET") {
        try {
          const supabaseUrl=env.SUPABASE_URL, secretKey=env.SUPABASE_SECRET_KEY;
          if(!supabaseUrl||!secretKey)return json({ok:false,error:"Server belum dikonfigurasi."},503);
          const registrationId=url.searchParams.get("registrationId")||"";
          const guestCode=url.searchParams.get("guestCode")||"";
          if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"Kode pendaftaran tidak valid."},400);
          const headers={apikey:secretKey,authorization:"Bearer "+secretKey,"content-type":"application/json"};
          const authHeader=request.headers.get("authorization")||"";
          let userId=null;
          if(authHeader.startsWith("Bearer ")){
            const userResponse=await fetch(new URL("/auth/v1/user",supabaseUrl),{headers:{apikey:secretKey,authorization:authHeader},signal:AbortSignal.timeout(8000)});
            if(!userResponse.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
            userId=(await userResponse.json()).id;
          }
          const regUrl=new URL("/rest/v1/registrations",supabaseUrl);
          regUrl.searchParams.set("select","id,user_id,guest_code_hash,status,session_id");
          regUrl.searchParams.set("id","eq."+registrationId);regUrl.searchParams.set("limit","1");
          const regResponse=await fetch(regUrl,{headers,signal:AbortSignal.timeout(8000)});
          if(!regResponse.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);
          const registration=(await regResponse.json())[0];
          if(!registration)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
          let authorized=false;
          if(registration.user_id&&userId)authorized=registration.user_id===userId;
          else if(!registration.user_id&&guestCode&&registration.guest_code_hash){
            const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(guestCode.toUpperCase()));
            const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
            authorized=hash===registration.guest_code_hash;
          }
          if(!authorized)return json({ok:false,error:"Tidak memiliki akses untuk melihat status pendaftaran ini."},403);
          const txUrl=new URL("/rest/v1/payment_transactions",supabaseUrl);
          txUrl.searchParams.set("select","status,provider,provider_reference");
          txUrl.searchParams.set("registration_id","eq."+registration.id);txUrl.searchParams.set("limit","1");
          const txResponse=await fetch(txUrl,{headers,signal:AbortSignal.timeout(8000)});
          if(!txResponse.ok)return json({ok:false,error:"Gagal memeriksa transaksi pembayaran."},502);
          const transaction=(await txResponse.json())[0];
          const paid=transaction?.provider==="swebe_pay"&&transaction.status==="paid"&&registration.status==="confirmed";
          let whatsappGroupUrl=null;
          if(paid){
            const groupUrl=new URL("/rest/v1/session_private_details",supabaseUrl);
            groupUrl.searchParams.set("select","whatsapp_group_url");
            groupUrl.searchParams.set("session_id","eq."+registration.session_id);groupUrl.searchParams.set("limit","1");
            const groupResponse=await fetch(groupUrl,{headers,signal:AbortSignal.timeout(8000)});
            if(groupResponse.ok)whatsappGroupUrl=(await groupResponse.json())[0]?.whatsapp_group_url||null;
          }
          return json({ok:true,paid,status:paid?"paid":transaction?.status||"pending",whatsappGroupUrl});
        }catch(error){return json({ok:false,error:String(error?.message||"Gagal memeriksa pembayaran.")},502);}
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
          const paymentMethod=String(body.paymentMethod||"qris_all_payment");
          if(!["qris_all_payment","dana_app"].includes(paymentMethod))return json({ok:false,error:"Metode pembayaran tidak valid."},400);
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
          let code=null,guestHash=null;
          if(!userId){
            const supplied=String(body.guestAccessCode||"").trim().toUpperCase();
            if(supplied){
              if(!/^[A-F0-9]{18,24}$/.test(supplied))return json({ok:false,error:"Kode akses Guest tidak valid."},400);
              code=supplied;guestHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");
              const [a1,a2]=await Promise.all([fetch(new URL("/rest/v1/registrations?select=id&guest_code_hash=eq."+guestHash+"&limit=1",supabaseUrl),{headers}),fetch(new URL("/rest/v1/offline_payments?select=order_id&access_code_hash=eq."+guestHash+"&limit=1",supabaseUrl),{headers})]);
              if(!a1.ok||!a2.ok)return json({ok:false,error:"Gagal memvalidasi kode Guest."},502);
              if(!(await a1.json()).length&&!(await a2.json()).length)return json({ok:false,error:"Kode akses Guest belum terdaftar."},403);
            }else{code=Array.from(crypto.getRandomValues(new Uint8Array(9)),b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();guestHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");}
          }
          const teamRes=await fetch(new URL("/rest/v1/teams",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp,created_by:userId}),signal:AbortSignal.timeout(10000)});
          if(!teamRes.ok){const d=await teamRes.text();return json({ok:false,error:"Gagal menyimpan data tim: "+d.slice(0,300)},502);}
          const team=(await teamRes.json())[0];
          const registrationCode="SWB-"+code.slice(0,8);
          const regRes=await fetch(new URL("/rest/v1/registrations",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({registration_code:registrationCode,team_id:team.id,session_id:sessionId,user_id:userId,fee_amount:5000,status:"pending",guest_code_hash:guestHash,payment_expires_at:new Date(Date.now()+15*60*1000).toISOString()}),signal:AbortSignal.timeout(10000)});
          if(!regRes.ok){await fetch(new URL("/rest/v1/teams?id=eq."+team.id,supabaseUrl),{method:"DELETE",headers});const d=await regRes.text();return json({ok:false,error:"Gagal menyimpan pendaftaran: "+d.slice(0,300)},502);}
          const registration=(await regRes.json())[0];
          const payRes=await fetch(new URL("/rest/v1/payment_transactions",supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({registration_id:registration.id,provider:"manual_qris",provider_reference:null,amount:5000,status:"pending",payment_method:paymentMethod}),signal:AbortSignal.timeout(10000)});
          if(!payRes.ok){await fetch(new URL("/rest/v1/registrations?id=eq."+registration.id,supabaseUrl),{method:"DELETE",headers});await fetch(new URL("/rest/v1/teams?id=eq."+team.id,supabaseUrl),{method:"DELETE",headers});const d=await payRes.text();return json({ok:false,error:"Data pendaftaran tersimpan, tetapi transaksi pembayaran gagal dibuat: "+d.slice(0,300)},502);}
          let invoice=null, paymentMessage=null;
          if(env.SWEBE_PAY_API_KEY){
            try{
              const gatewayResponse=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:5000,description:"FT 5K - "+teamName+" - "+registrationCode,idempotency_key:"ft-swebe-"+registration.id,payment_method:paymentMethod}),signal:AbortSignal.timeout(15000)});
              const gatewayData=await gatewayResponse.json();
              if(!gatewayResponse.ok||!gatewayData.payment||!gatewayData.qris_payload) throw new Error(gatewayData.error||"Gateway belum dapat membuat QR checkout.");
              const patchUrl=new URL("/rest/v1/payment_transactions?registration_id=eq."+registration.id,supabaseUrl);
              const patch=await fetch(patchUrl,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({provider:"swebe_pay",provider_reference:gatewayData.payment.id,payment_method:paymentMethod}),signal:AbortSignal.timeout(10000)});
              if(!patch.ok) throw new Error("Invoice gateway dibuat tetapi transaksi FT SWEBE gagal ditautkan.");
              invoice={id:gatewayData.payment.id,invoice:gatewayData.payment.invoice,amount:gatewayData.payment.amount,uniqueCode:gatewayData.payment.unique_code,totalAmount:gatewayData.payment.total_amount,expiresAt:gatewayData.payment.expires_at,qrisPayload:gatewayData.qris_payload,paymentMethod:gatewayData.payment_method||paymentMethod,livePaymentEnabled:false};
              paymentMessage=gatewayData.message||"QR checkout berhasil dibuat.";
            }catch(error){paymentMessage=String(error?.message||"SWEBE PAY belum dapat dihubungi.");}
          }else{paymentMessage="Konfigurasi SWEBE_PAY_API_KEY belum tersedia pada Worker FT SWEBE.";}
          return json({ok:true,registration:{id:registration.id,code:registrationCode,teamName,sessionId,fee:5000,status:"pending",member:!!userId,guestAccessCode:userId?null:code},invoice,paymentMessage,message:"Pendaftaran berhasil dibuat. Pembayaran masih menunggu konfirmasi."},201);
        } catch(e) { return json({ok:false,error:"Terjadi kendala saat memproses pendaftaran: "+String(e?.message||e)},502); }
      }

      if (url.pathname === "/api/member/payment-checkout" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,auth=request.headers.get("authorization")||"";
          if(!base||!key||!env.SWEBE_PAY_API_KEY||!auth.startsWith("Bearer "))return json({ok:false,error:"Sesi atau konfigurasi pembayaran tidak tersedia."},401);
          const ur=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(8000)});
          if(!ur.ok)return json({ok:false,error:"Sesi Member tidak valid."},401);
          const user=await ur.json(),body=await request.json(),h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          if(body.orderId){
            const orderId=String(body.orderId);
            if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
            const q=new URL("/rest/v1/offline_registrations",base);q.searchParams.set("select","order_id,user_id");q.searchParams.set("order_id","eq."+orderId);q.searchParams.set("user_id","eq."+user.id);q.searchParams.set("limit","1");
            const qr=await fetch(q,{headers:h});if(!qr.ok||!(await qr.json()).length)return json({ok:false,error:"Pesanan tidak ditemukan atau bukan milik akun ini."},404);
            const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("select","status,provider,provider_reference,invoice_code,amount,total_amount,qris_payload,expires_at,paid_at");p.searchParams.set("order_id","eq."+orderId);p.searchParams.set("limit","1");
            const pr=await fetch(p,{headers:h});if(!pr.ok)return json({ok:false,error:"Gagal memuat invoice Tour Offline."},502);
            const payment=(await pr.json())[0];if(!payment)return json({ok:false,error:"Invoice tidak ditemukan."},404);
            if(payment.status!=="pending")return json({ok:false,error:payment.status==="paid"?"Pembayaran sudah berhasil.":"Invoice tidak lagi berstatus menunggu pembayaran."},409);
            if(!payment.expires_at||Date.parse(payment.expires_at)<=Date.now())return json({ok:false,error:"Waktu pembayaran telah berakhir. Invoice ini tidak dapat digunakan lagi."},410);
            if(!payment.qris_payload)return json({ok:false,error:"QRIS belum tersedia untuk invoice ini. Hubungi Admin."},409);
            return json({ok:true,type:"offline",invoice:{id:payment.provider_reference,invoice:payment.invoice_code,amount:payment.amount,totalAmount:payment.total_amount,qrisPayload:payment.qris_payload,expiresAt:payment.expires_at}});
          }
          const registrationId=String(body.registrationId||"");
          if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"Kode pendaftaran tidak valid."},400);
          const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,user_id,registration_code,status,session_id,fee_amount,payment_expires_at,team_id");q.searchParams.set("id","eq."+registrationId);q.searchParams.set("user_id","eq."+user.id);q.searchParams.set("limit","1");
          const rr=await fetch(q,{headers:h});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);
          const reg=(await rr.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan atau bukan milik akun ini."},404);
          if(reg.status!=="pending")return json({ok:false,error:"Pendaftaran tidak lagi menunggu pembayaran."},409);
          if(!reg.payment_expires_at||Date.parse(reg.payment_expires_at)<=Date.now())return json({ok:false,error:"Waktu pembayaran telah berakhir. Invoice ini tidak dapat digunakan lagi."},410);
          const tq=new URL("/rest/v1/payment_transactions",base);tq.searchParams.set("select","id,amount,status,provider,provider_reference,payment_method");tq.searchParams.set("registration_id","eq."+registrationId);tq.searchParams.set("limit","1");
          const tr=await fetch(tq,{headers:h});if(!tr.ok)return json({ok:false,error:"Gagal memeriksa transaksi."},502);
          const tx=(await tr.json())[0];if(!tx||tx.status!=="pending"||tx.provider!=="swebe_pay")return json({ok:false,error:"Transaksi tidak tersedia untuk pembayaran ulang."},409);
          const teamQ=new URL("/rest/v1/teams",base);teamQ.searchParams.set("select","team_name");teamQ.searchParams.set("id","eq."+reg.team_id);teamQ.searchParams.set("limit","1");
          const teamR=await fetch(teamQ,{headers:h});const team=teamR.ok?(await teamR.json())[0]:null;
          const gateway=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:Number(tx.amount),description:"SCRIM ONLINE - "+(team?.team_name||"Member")+" - "+reg.registration_code,idempotency_key:"ft-swebe-"+registrationId,payment_method:tx.payment_method||"qris_all_payment"}),signal:AbortSignal.timeout(15000)});
          const gd=await gateway.json();if(!gateway.ok||!gd.payment||!gd.qris_payload)return json({ok:false,error:gd.error||"Gateway belum dapat menyiapkan QRIS."},502);
          if(gd.payment.expires_at&&Date.parse(gd.payment.expires_at)<=Date.now())return json({ok:false,error:"Invoice dari gateway sudah kedaluwarsa. Hubungi Admin untuk pemeriksaan."},409);
          const patch=new URL("/rest/v1/payment_transactions",base);patch.searchParams.set("id","eq."+tx.id);patch.searchParams.set("status","eq.pending");
          const saved=await fetch(patch,{method:"PATCH",headers:{...h,Prefer:"return=minimal"},body:JSON.stringify({provider_reference:gd.payment.id})});
          if(!saved.ok)return json({ok:false,error:"Invoice tersedia tetapi gagal ditautkan ke transaksi."},502);
          return json({ok:true,type:"scrim",invoice:{id:gd.payment.id,invoice:gd.payment.invoice,amount:gd.payment.amount,uniqueCode:gd.payment.unique_code,totalAmount:gd.payment.total_amount,qrisPayload:gd.qris_payload,expiresAt:gd.payment.expires_at}});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/guest/payment-checkout" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,body=await request.json(),code=String(body.accessCode||"").trim().toUpperCase();
          if(!base||!key||!env.SWEBE_PAY_API_KEY||!/^[A-F0-9]{18,24}$/.test(code))return json({ok:false,error:"Kode akses Guest atau konfigurasi pembayaran tidak valid."},400);
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          if(body.orderId){
            const orderId=String(body.orderId);if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"Kode pesanan tidak valid."},400);
            const p=new URL("/rest/v1/offline_payments",base);p.searchParams.set("select","order_id,status,access_code_hash,provider_reference,invoice_code,amount,total_amount,qris_payload,expires_at");p.searchParams.set("order_id","eq."+orderId);p.searchParams.set("access_code_hash","eq."+hash);p.searchParams.set("limit","1");
            const r=await fetch(p,{headers:h});if(!r.ok)return json({ok:false,error:"Gagal memeriksa invoice Tour Offline."},502);const pay=(await r.json())[0];
            if(!pay)return json({ok:false,error:"Invoice tidak ditemukan untuk kode Guest ini."},404);
            if(pay.status!=="pending")return json({ok:false,error:pay.status==="paid"?"Pembayaran sudah berhasil.":"Invoice tidak lagi menunggu pembayaran."},409);
            if(!pay.expires_at||Date.parse(pay.expires_at)<=Date.now())return json({ok:false,error:"Invoice telah kedaluwarsa."},410);
            if(!pay.qris_payload)return json({ok:false,error:"QRIS invoice belum tersedia. Hubungi Admin."},409);
            return json({ok:true,type:"offline",invoice:{id:pay.provider_reference,invoice:pay.invoice_code,amount:pay.amount,totalAmount:pay.total_amount,qrisPayload:pay.qris_payload,expiresAt:pay.expires_at}});
          }
          const registrationId=String(body.registrationId||"");if(!/^[0-9a-f-]{36}$/i.test(registrationId))return json({ok:false,error:"Kode pendaftaran tidak valid."},400);
          const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,registration_code,status,session_id,team_id,fee_amount,payment_expires_at,guest_code_hash");q.searchParams.set("id","eq."+registrationId);q.searchParams.set("guest_code_hash","eq."+hash);q.searchParams.set("limit","1");
          const rr=await fetch(q,{headers:h});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);const reg=(await rr.json())[0];
          if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan untuk kode Guest ini."},404);
          if(reg.status!=="pending")return json({ok:false,error:"Pendaftaran tidak lagi menunggu pembayaran."},409);
          if(!reg.payment_expires_at||Date.parse(reg.payment_expires_at)<=Date.now())return json({ok:false,error:"Invoice telah kedaluwarsa."},410);
          const tq=new URL("/rest/v1/payment_transactions",base);tq.searchParams.set("select","amount,status,provider,provider_reference,payment_method");tq.searchParams.set("registration_id","eq."+registrationId);tq.searchParams.set("limit","1");
          const tr=await fetch(tq,{headers:h});if(!tr.ok)return json({ok:false,error:"Gagal memeriksa transaksi."},502);const tx=(await tr.json())[0];
          if(!tx||tx.status!=="pending"||tx.provider!=="swebe_pay")return json({ok:false,error:"Transaksi ini tidak tersedia untuk pembayaran QRIS."},409);
          const teamQ=new URL("/rest/v1/teams",base);teamQ.searchParams.set("select","team_name");teamQ.searchParams.set("id","eq."+reg.team_id);teamQ.searchParams.set("limit","1");const teamR=await fetch(teamQ,{headers:h});const team=(teamR.ok?(await teamR.json())[0]:null);
          const gateway=await fetch("https://pay.swebe.site/api/v1/payments",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.SWEBE_PAY_API_KEY},body:JSON.stringify({amount:Number(tx.amount||reg.fee_amount||5000),description:"FT 5K - "+(team?.team_name||reg.registration_code)+" - "+reg.registration_code,idempotency_key:"ft-swebe-"+registrationId}),signal:AbortSignal.timeout(15000)});
          const gd=await gateway.json();if(!gateway.ok||!gd.payment||!gd.qris_payload)return json({ok:false,error:gd.error||"Gagal memuat invoice QRIS."},502);
          if(tx.provider_reference!==gd.payment.id){const patch=new URL("/rest/v1/payment_transactions?registration_id=eq."+registrationId,base);const saved=await fetch(patch,{method:"PATCH",headers:{...h,Prefer:"return=minimal"},body:JSON.stringify({provider_reference:gd.payment.id})});if(!saved.ok)return json({ok:false,error:"Invoice tersedia tetapi gagal ditautkan."},502);}
          return json({ok:true,type:"scrim",invoice:{id:gd.payment.id,invoice:gd.payment.invoice,amount:gd.payment.amount,uniqueCode:gd.payment.unique_code,totalAmount:gd.payment.total_amount,qrisPayload:gd.qris_payload,expiresAt:gd.payment.expires_at}});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/guest/history" && request.method === "POST") {
          await syncExpiredOfflinePayments(env.SUPABASE_URL,env.SUPABASE_SECRET_KEY);
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,body=await request.json();
          const code=String(body.accessCode||"").trim().toUpperCase();
          if(!base||!key||! /^[A-F0-9]{18,24}$/.test(code))return json({ok:false,error:"Masukkan kode akses Guest yang valid."},400);
          const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));
          const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const rq=new URL("/rest/v1/registrations",base);rq.searchParams.set("select","id,registration_code,status,created_at,session_id,team_id,payment_expires_at");rq.searchParams.set("guest_code_hash","eq."+hash);rq.searchParams.set("order","created_at.desc");rq.searchParams.set("limit","100");
          const oq=new URL("/rest/v1/offline_payments",base);oq.searchParams.set("select","order_id,status,total_amount,paid_at,created_at,provider_reference,invoice_code,amount,qris_payload,expires_at,event_mode_id,access_code_hash");oq.searchParams.set("access_code_hash","eq."+hash);oq.searchParams.set("order","created_at.desc");oq.searchParams.set("limit","100");
          const [rr,pr]=await Promise.all([fetch(rq,{headers:h}),fetch(oq,{headers:h})]);
          if(!rr.ok||!pr.ok)return json({ok:false,error:"Gagal memuat riwayat Guest."},502);
          const regs=await rr.json(),offlinePayments=await pr.json();
          if(!regs.length&&!offlinePayments.length)return json({ok:false,error:"Kode akses tidak ditemukan. Periksa kembali kode Guest kamu."},404);
          const ids=regs.map(x=>x.id),teamIds=[...new Set(regs.map(x=>x.team_id))],sessionIds=[...new Set(regs.map(x=>x.session_id))];
          let tx=[],teams=[],sessions=[],groups=[];
          if(ids.length){const u=new URL("/rest/v1/payment_transactions",base);u.searchParams.set("select","registration_id,amount,status,paid_at,created_at,provider,provider_reference");u.searchParams.set("registration_id","in.("+ids.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)tx=await r.json();}
          if(teamIds.length){const u=new URL("/rest/v1/teams",base);u.searchParams.set("select","id,team_name,captain_name,whatsapp");u.searchParams.set("id","in.("+teamIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)teams=await r.json();}
          if(sessionIds.length){const su=new URL("/rest/v1/sessions",base);su.searchParams.set("select","id,session_name,operational_date,starts_at");su.searchParams.set("id","in.("+sessionIds.join(",")+")");const gu=new URL("/rest/v1/session_private_details",base);gu.searchParams.set("select","session_id,whatsapp_group_url");gu.searchParams.set("session_id","in.("+sessionIds.join(",")+")");const [sr,gr]=await Promise.all([fetch(su,{headers:h}),fetch(gu,{headers:h})]);if(sr.ok)sessions=await sr.json();if(gr.ok)groups=await gr.json();}
          const offlineOrderIds=offlinePayments.map(x=>x.order_id);let offline=[];
          if(offlineOrderIds.length){const u=new URL("/rest/v1/offline_registrations",base);u.searchParams.set("select","id,registration_code,team_name,captain_name,whatsapp,status,fee_amount,created_at,event_id,event_mode_id,order_id,slot_number");u.searchParams.set("order_id","in.("+offlineOrderIds.join(",")+")");u.searchParams.set("order","created_at.desc");const r=await fetch(u,{headers:h});if(r.ok)offline=await r.json();}
          const eventIds=[...new Set(offline.map(x=>x.event_id))],modeIds=[...new Set(offline.map(x=>x.event_mode_id))];
          let events=[],modes=[];
          if(eventIds.length){const u=new URL("/rest/v1/offline_events",base);u.searchParams.set("select","id,title,event_date,location");u.searchParams.set("id","in.("+eventIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)events=await r.json();}
          if(modeIds.length){const u=new URL("/rest/v1/offline_event_modes",base);u.searchParams.set("select","id,mode,whatsapp_group_url");u.searchParams.set("id","in.("+modeIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)modes=await r.json();}
          const sessionMap=Object.fromEntries(sessions.map(x=>[x.id,x])),teamMap=Object.fromEntries(teams.map(x=>[x.id,x])),txMap=Object.fromEntries(tx.map(x=>[x.registration_id,x])),groupMap=Object.fromEntries(groups.map(x=>[x.session_id,x.whatsapp_group_url])),eventMap=Object.fromEntries(events.map(x=>[x.id,x])),modeMap=Object.fromEntries(modes.map(x=>[x.id,x])),offlinePayMap=Object.fromEntries(offlinePayments.map(x=>[x.order_id,x]));
          return json({ok:true,scrimOnline:regs.map(x=>({...x,team:teamMap[x.team_id]||null,session:sessionMap[x.session_id]||null,payment:txMap[x.id]||null,whatsappGroupUrl:groupMap[x.session_id]||null})),offline:offline.map(x=>({...x,event:eventMap[x.event_id]||null,mode:modeMap[x.event_mode_id]?.mode||null,whatsappGroupUrl:modeMap[x.event_mode_id]?.whatsapp_group_url||null,payment:offlinePayMap[x.order_id]||null,slotCount:offline.filter(y=>y.order_id===x.order_id).length}))});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/guest/update-registration" && request.method === "POST") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,body=await request.json();
          const code=String(body.accessCode||"").trim().toUpperCase(),type=String(body.type||""),id=String(body.id||"");
          const teamName=String(body.teamName||"").trim(),captainName=String(body.captainName||"").trim(),whatsapp=String(body.whatsapp||"").trim().replace(/[^0-9+]/g,"");
          if(!base||!key||! /^[A-F0-9]{18,24}$/.test(code))return json({ok:false,error:"Kode akses Guest tidak valid."},400);
          if(!["scrim","offline"].includes(type)||!/^[0-9a-f-]{36}$/i.test(id))return json({ok:false,error:"Data pendaftaran tidak valid."},400);
          if(teamName.length<2||teamName.length>60||captainName.length<2||captainName.length>60||whatsapp.replace(/\D/g,"").length<9||whatsapp.length>20)return json({ok:false,error:"Nama tim, nama kapten, atau nomor WhatsApp tidak valid."},400);
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))),b=>b.toString(16).padStart(2,"0")).join("");
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          if(type==="scrim"){
            const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,team_id,status");q.searchParams.set("id","eq."+id);q.searchParams.set("guest_code_hash","eq."+hash);q.searchParams.set("limit","1");
            const r=await fetch(q,{headers:h});if(!r.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran."},502);const reg=(await r.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
            const tq=new URL("/rest/v1/payment_transactions",base);tq.searchParams.set("select","status");tq.searchParams.set("registration_id","eq."+id);tq.searchParams.set("limit","1");
            const tr=await fetch(tq,{headers:h});if(!tr.ok)return json({ok:false,error:"Gagal memeriksa pembayaran."},502);const tx=(await tr.json())[0];
            if(String(tx?.status||"").toLowerCase()!=="pending")return json({ok:false,error:"Data tidak dapat diubah karena pembayaran bukan PENDING."},409);
            const u=new URL("/rest/v1/teams",base);u.searchParams.set("id","eq."+reg.team_id);
            const saved=await fetch(u,{method:"PATCH",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp})});
            if(!saved.ok)return json({ok:false,error:"Gagal menyimpan perubahan data tim."},502);
          }else{
            const q=new URL("/rest/v1/offline_registrations",base);q.searchParams.set("select","id,order_id");q.searchParams.set("id","eq."+id);q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","1");
            const r=await fetch(q,{headers:h});if(!r.ok)return json({ok:false,error:"Gagal memeriksa pendaftaran offline."},502);const reg=(await r.json())[0];if(!reg)return json({ok:false,error:"Pendaftaran tidak ditemukan."},404);
            const pq=new URL("/rest/v1/offline_payments",base);pq.searchParams.set("select","status");pq.searchParams.set("order_id","eq."+reg.order_id);pq.searchParams.set("access_code_hash","eq."+hash);pq.searchParams.set("limit","1");
            const pr=await fetch(pq,{headers:h});if(!pr.ok)return json({ok:false,error:"Gagal memeriksa pembayaran offline."},502);const pay=(await pr.json())[0];if(!pay)return json({ok:false,error:"Pesanan tidak cocok dengan kode Guest."},404);
            if(String(pay.status||"").toLowerCase()!=="pending")return json({ok:false,error:"Data tidak dapat diubah karena pembayaran bukan PENDING."},409);
            const u=new URL("/rest/v1/offline_registrations",base);u.searchParams.set("order_id","eq."+reg.order_id);u.searchParams.set("status","eq.pending");
            const saved=await fetch(u,{method:"PATCH",headers:{...h,Prefer:"return=representation"},body:JSON.stringify({team_name:teamName,captain_name:captainName,whatsapp})});
            if(!saved.ok)return json({ok:false,error:"Gagal menyimpan perubahan data offline."},502);
          }
          return json({ok:true,message:"Data pendaftaran berhasil diperbarui."});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/member/history" && request.method === "GET") {
          await syncExpiredOfflinePayments(env.SUPABASE_URL,env.SUPABASE_SECRET_KEY);
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,auth=request.headers.get("authorization")||"";
          if(!base||!key||!auth.startsWith("Bearer "))return json({ok:false,error:"Silakan masuk sebagai Member."},401);
          const userResponse=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(8000)});
          if(!userResponse.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
          const user=await userResponse.json();
          if(user.banned_until&&Date.parse(user.banned_until)>Date.now())return json({ok:false,error:"Akun dinonaktifkan. Hubungi Owner SWEBE."},403);
          if(!user.email_confirmed_at)return json({ok:false,error:"Email belum diverifikasi."},403);
          const h={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
          const q=new URL("/rest/v1/registrations",base);q.searchParams.set("select","id,registration_code,status,created_at,session_id,team_id,user_id,payment_expires_at");q.searchParams.set("user_id","eq."+user.id);q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","100");
          const [rr,sr]=await Promise.all([fetch(q,{headers:h}),fetch(new URL("/rest/v1/sessions?select=id,session_name,operational_date,starts_at&limit=500",base),{headers:h})]);
          if(!rr.ok||!sr.ok)return json({ok:false,error:"Gagal memuat riwayat Scrim Online."},502);
          const registrations=await rr.json(),sessions=await sr.json(),sessionMap=Object.fromEntries(sessions.map(x=>[x.id,x]));
          const ids=registrations.map(x=>x.id);let payments=[];
          if(ids.length){const p=new URL("/rest/v1/payment_transactions",base);p.searchParams.set("select","registration_id,amount,status,paid_at,created_at,provider,provider_reference");p.searchParams.set("registration_id","in.("+ids.join(",")+")");const pr=await fetch(p,{headers:h});if(pr.ok)payments=await pr.json();}
          const payMap=Object.fromEntries(payments.map(x=>[x.registration_id,x]));
          const oq=new URL("/rest/v1/offline_registrations",base);oq.searchParams.set("select","id,registration_code,team_name,captain_name,status,fee_amount,created_at,event_id,event_mode_id,order_id,user_id,slot_number");oq.searchParams.set("user_id","eq."+user.id);oq.searchParams.set("order","created_at.desc");oq.searchParams.set("limit","100");
          const or=await fetch(oq,{headers:h});if(!or.ok)return json({ok:false,error:"Gagal memuat riwayat Tour Offline."},502);
          const offline=await or.json(),eventIds=[...new Set(offline.map(x=>x.event_id))],modeIds=[...new Set(offline.map(x=>x.event_mode_id))],orderIds=[...new Set(offline.map(x=>x.order_id))];
          let events=[],modes=[],offlinePayments=[];
          if(eventIds.length){const u=new URL("/rest/v1/offline_events",base);u.searchParams.set("select","id,title,event_date,location");u.searchParams.set("id","in.("+eventIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)events=await r.json();}
          if(modeIds.length){const u=new URL("/rest/v1/offline_event_modes",base);u.searchParams.set("select","id,mode,whatsapp_group_url");u.searchParams.set("id","in.("+modeIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)modes=await r.json();}
          if(orderIds.length){const u=new URL("/rest/v1/offline_payments",base);u.searchParams.set("select","order_id,status,total_amount,paid_at,created_at,provider_reference,invoice_code,amount,qris_payload,expires_at");u.searchParams.set("order_id","in.("+orderIds.join(",")+")");const r=await fetch(u,{headers:h});if(r.ok)offlinePayments=await r.json();}
          const sessionIds=[...new Set(registrations.map(x=>x.session_id))];let sessionGroups=[];if(sessionIds.length){const gu=new URL("/rest/v1/session_private_details",base);gu.searchParams.set("select","session_id,whatsapp_group_url");gu.searchParams.set("session_id","in.("+sessionIds.join(",")+")");const gr=await fetch(gu,{headers:h});if(gr.ok)sessionGroups=await gr.json();}const sessionGroupMap=Object.fromEntries(sessionGroups.map(x=>[x.session_id,x.whatsapp_group_url]));
          const eventMap=Object.fromEntries(events.map(x=>[x.id,x])),modeMap=Object.fromEntries(modes.map(x=>[x.id,x])),offlinePayMap=Object.fromEntries(offlinePayments.map(x=>[x.order_id,x]));
          return json({ok:true,profile:{id:user.id,email:user.email,fullName:user.user_metadata?.full_name||"",whatsapp:user.user_metadata?.whatsapp||"",emailVerifiedAt:user.email_confirmed_at,createdAt:user.created_at},scrimOnline:registrations.map(x=>({...x,session:sessionMap[x.session_id]||null,whatsappGroupUrl:sessionGroupMap[x.session_id]||null,payment:payMap[x.id]||null})),offline:offline.map(x=>({...x,event:eventMap[x.event_id]||null,mode:modeMap[x.event_mode_id]?.mode||null,whatsappGroupUrl:modeMap[x.event_mode_id]?.whatsapp_group_url||null,payment:offlinePayMap[x.order_id]||null,slotCount:offlinePayMap[x.order_id]?.slot_count||offline.filter(y=>y.order_id===x.order_id).length}))});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
      }

      if (url.pathname === "/api/member/profile" && request.method === "PATCH") {
        try {
          const base=env.SUPABASE_URL,key=env.SUPABASE_SECRET_KEY,auth=request.headers.get("authorization")||"";
          if(!base||!key||!auth.startsWith("Bearer "))return json({ok:false,error:"Silakan masuk sebagai Member."},401);
          const userResponse=await fetch(new URL("/auth/v1/user",base),{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(8000)});
          if(!userResponse.ok)return json({ok:false,error:"Sesi login tidak valid."},401);
          const user=await userResponse.json();
          if(!user.email_confirmed_at)return json({ok:false,error:"Email belum diverifikasi."},403);
          if(user.banned_until&&Date.parse(user.banned_until)>Date.now())return json({ok:false,error:"Akun dinonaktifkan."},403);
          const body=await request.json(),fullName=String(body.fullName||"").trim(),whatsapp=String(body.whatsapp||"").trim();
          if(fullName.length<2||fullName.length>80)return json({ok:false,error:"Nama harus 2–80 karakter."},400);
          if(whatsapp.length>20|| (whatsapp&&!/^[+0-9\\s().-]{8,20}$/.test(whatsapp)))return json({ok:false,error:"Nomor WhatsApp tidak valid."},400);
          const update=await fetch(new URL("/auth/v1/user",base),{method:"PUT",headers:{apikey:key,authorization:auth,"content-type":"application/json"},body:JSON.stringify({data:{...(user.user_metadata||{}),full_name:fullName,whatsapp}}),signal:AbortSignal.timeout(8000)});
          if(!update.ok)return json({ok:false,error:"Gagal menyimpan profil Member: "+(await update.text()).slice(0,250)},502);
          const updated=await update.json();
          return json({ok:true,profile:{id:user.id,email:user.email,fullName:updated.user_metadata?.full_name||fullName,whatsapp:updated.user_metadata?.whatsapp||whatsapp}});
        }catch(e){return json({ok:false,error:String(e?.message||e)},502);}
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
            payUrl.searchParams.set("select","amount,created_at");
            payUrl.searchParams.set("status","eq.paid");
            const payRes = await fetch(payUrl, { headers, signal: AbortSignal.timeout(8000) });
            if (!payRes.ok) throw new Error("Gagal membaca pemasukan");
            const payments = await payRes.json();
            const offlinePayUrl=new URL("/rest/v1/offline_payments",ctx.supabaseUrl);offlinePayUrl.searchParams.set("select","amount,created_at");offlinePayUrl.searchParams.set("status","eq.paid");const offlinePayRes=await fetch(offlinePayUrl,{headers,signal:AbortSignal.timeout(8000)});if(!offlinePayRes.ok)throw new Error("Gagal membaca pemasukan Tour Offline");const offlinePayments=await offlinePayRes.json();const offlineRevenue=offlinePayments.reduce((sum,p)=>sum+Number(p.amount||0),0);const [runningOfflineEvents,closedOfflineEvents,offlineRegistrations]=await Promise.all([count("offline_events",{status:"eq.open",is_archived:"eq.false"}),count("offline_events",{status:"in.(closed,completed)",is_archived:"eq.false"}),count("offline_registrations")]);const period=["daily","weekly","monthly"].includes(url.searchParams.get("period"))?url.searchParams.get("period"):"daily";
            const shift=7*60*60*1000,localNow=new Date(Date.now()+shift),todayKey=localNow.toISOString().slice(0,10);
            const startOfWeek=key=>{const d=new Date(key+"T00:00:00Z");const day=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-day);return d.toISOString().slice(0,10);};
            const bucketKey=value=>{const d=new Date(new Date(value).getTime()+shift);const day=d.toISOString().slice(0,10);return period==="daily"?day:period==="weekly"?startOfWeek(day):day.slice(0,7);};
            const buckets=new Map();
            if(period==="daily"){for(let n=13;n>=0;n--){const d=new Date(Date.parse(todayKey+"T00:00:00Z")-n*86400000),key=d.toISOString().slice(0,10);buckets.set(key,{key,label:new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",timeZone:"UTC"}).format(d),scrim:0,offline:0,total:0});}}
            else if(period==="weekly"){const monday=startOfWeek(todayKey);for(let n=7;n>=0;n--){const d=new Date(Date.parse(monday+"T00:00:00Z")-n*7*86400000),key=d.toISOString().slice(0,10);buckets.set(key,{key,label:new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",timeZone:"UTC"}).format(d),scrim:0,offline:0,total:0});}}
            else {const ym=todayKey.slice(0,7);const [yy,mm]=ym.split("-").map(Number);for(let n=11;n>=0;n--){const d=new Date(Date.UTC(yy,mm-1-n,1)),key=d.toISOString().slice(0,7);buckets.set(key,{key,label:new Intl.DateTimeFormat("id-ID",{month:"short",year:"2-digit",timeZone:"UTC"}).format(d),scrim:0,offline:0,total:0});}}
            for(const p of payments){const key=bucketKey(p.created_at),row=buckets.get(key);if(row){row.scrim+=Number(p.amount||0);row.total+=Number(p.amount||0);}}
            for(const p of offlinePayments){const key=bucketKey(p.created_at),row=buckets.get(key);if(row){row.offline+=Number(p.amount||0);row.total+=Number(p.amount||0);}}
            const revenueSeries=[...buckets.values()];
            const revenueSummary=revenueSeries.reduce((out,row)=>({scrim:out.scrim+row.scrim,offline:out.offline+row.offline,total:out.total+row.total}),{scrim:0,offline:0,total:0});
            const auditUrl = new URL("/rest/v1/audit_logs", ctx.supabaseUrl);
            auditUrl.searchParams.set("select","id,action,target_type,created_at");
            auditUrl.searchParams.set("order","created_at.desc");
            auditUrl.searchParams.set("limit","6");
            const auditRes = await fetch(auditUrl, { headers, signal: AbortSignal.timeout(8000) });
            const activity = auditRes.ok ? await auditRes.json() : [];
            const scrimRevenue=payments.reduce((sum,p)=>sum+Number(p.amount||0),0);return json({ ok:true, stats:{ participants, activeSessions, paidPayments, revenue:scrimRevenue+offlineRevenue, scrimRevenue, offlineRevenue, offlinePaidPayments:offlinePayments.length, runningOfflineEvents, closedOfflineEvents, offlineRegistrations }, revenuePeriod:period, revenueSummary, revenueSeries, activity });
          }
          if (url.pathname === "/api/owner/participants" && request.method === "GET") {
            const q = new URL("/rest/v1/registrations", ctx.supabaseUrl);
            q.searchParams.set("select","id,registration_code,team_id,session_id,fee_amount,status,created_at");
            q.searchParams.set("order","created_at.desc");
            q.searchParams.set("limit","200");
            const r = await fetch(q,{headers,signal:AbortSignal.timeout(10000)});
            if(!r.ok){const detail=await r.text();return json({ok:false,error:"Gagal mengambil pendaftaran: "+detail.slice(0,500)},502);}
            const registrations=await r.json();
            const ids=[...new Set(registrations.map(x=>x.team_id).filter(Boolean))];
            const sessionIds=[...new Set(registrations.map(x=>x.session_id).filter(Boolean))];
            const fetchByIds=async(table,select,field,list)=>{
              if(!list.length)return [];
              const u=new URL("/rest/v1/"+table,ctx.supabaseUrl);
              u.searchParams.set("select",select);u.searchParams.set(field,"in.("+list.join(",")+")");
              const response=await fetch(u,{headers,signal:AbortSignal.timeout(10000)});
              if(!response.ok)throw new Error("Gagal mengambil data "+table);
              return response.json();
            };
            const [teams,sessions]=await Promise.all([
              fetchByIds("teams","id,team_name,captain_name,whatsapp","id",ids),
              fetchByIds("sessions","id,session_name,operational_date,starts_at","id",sessionIds)
            ]);
            const teamMap=Object.fromEntries(teams.map(x=>[x.id,x]));
            const sessionMap=Object.fromEntries(sessions.map(x=>[x.id,x]));
            return json({ok:true,participants:registrations.map(x=>({...x,team:teamMap[x.team_id]||null,session:sessionMap[x.session_id]||null}))});
          }
          if (url.pathname === "/api/owner/payments" && request.method === "GET") {
            const [txRes,offlineRes]=await Promise.all([
              fetch(new URL("/rest/v1/payment_transactions?select=id,registration_id,provider,provider_reference,amount,status,created_at,paid_at&order=created_at.desc&limit=1000",ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(12000)}),
              fetch(new URL("/rest/v1/offline_payments?select=id,order_id,provider,provider_reference,amount,total_amount,status,created_at,paid_at&order=created_at.desc&limit=1000",ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(12000)})
            ]);
            if(!txRes.ok){const detail=await txRes.text();return json({ok:false,error:"Gagal mengambil pembayaran SWEBE PAY: "+detail.slice(0,350)},502);}
            if(!offlineRes.ok){const detail=await offlineRes.text();return json({ok:false,error:"Gagal mengambil pembayaran Tour Offline: "+detail.slice(0,350)},502);}
            const [txRows,offlineRows]=await Promise.all([txRes.json(),offlineRes.json()]);
            const registrationIds=[...new Set(txRows.map(x=>x.registration_id).filter(Boolean))];
            const orderIds=[...new Set(offlineRows.map(x=>x.order_id).filter(Boolean))];
            const fetchIn=async(table,select,field,ids)=>{
              if(!ids.length)return [];
              const q=new URL("/rest/v1/"+table,ctx.supabaseUrl);q.searchParams.set("select",select);q.searchParams.set(field,"in.("+ids.join(",")+")");q.searchParams.set("limit","1000");
              const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error("Gagal mengambil detail "+table);return r.json();
            };
            const [registrations,offlineRegistrations]=await Promise.all([
              fetchIn("registrations","id,registration_code,team_id","id",registrationIds),
              fetchIn("offline_registrations","id,registration_code,team_name,captain_name,event_id,order_id","order_id",orderIds)
            ]);
            const regMap=Object.fromEntries(registrations.map(x=>[x.id,x]));
            const offlineByOrder={};for(const row of offlineRegistrations)(offlineByOrder[row.order_id]??=[]).push(row);
            const eventIds=[...new Set(offlineRegistrations.map(x=>x.event_id).filter(Boolean))];
            const events=await fetchIn("offline_events","id,event_name","id",eventIds);
            const eventMap=Object.fromEntries(events.map(x=>[x.id,x.event_name]));
            const scrim=txRows.map(x=>({...x,source:"scrim",source_label:"Scrim / FT SWEBE",code:regMap[x.registration_id]?.registration_code||"—",detail:"Pendaftaran Scrim"}));
            const offline=offlineRows.map(x=>({...x,source:"offline",source_label:"Tour Offline",code:(offlineByOrder[x.order_id]||[])[0]?.registration_code||"—",detail:eventMap[(offlineByOrder[x.order_id]||[])[0]?.event_id]||"Pendaftaran Tour Offline",amount:Number(x.total_amount??x.amount??0)}));
            const payments=[...scrim,...offline].sort((a,b)=>Date.parse(b.paid_at||b.created_at||0)-Date.parse(a.paid_at||a.created_at||0));
            const paid=payments.filter(x=>String(x.status).toLowerCase()==="paid");
            const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
            const todayPaid=paid.filter(x=>x.paid_at&&new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(x.paid_at))===today);
            return json({ok:true,payments,today:{date:today,count:todayPaid.length,total:todayPaid.reduce((n,x)=>n+Number(x.amount||0),0)},totals:{all:payments.length,paid:paid.length,pending:payments.filter(x=>x.status==="pending").length,amount:paid.reduce((n,x)=>n+Number(x.amount||0),0)},sources:{scrim:scrim.length,offline:offline.length}});
          }
          if (url.pathname === "/api/owner/members" && request.method === "GET") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Hanya Owner yang dapat mengelola Member."},403);
            const page=Math.max(1,Math.min(20,Number(url.searchParams.get("page")||1)));
            const r=await fetch(new URL("/auth/v1/admin/users?page="+page+"&per_page=100",ctx.supabaseUrl),{headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey},signal:AbortSignal.timeout(12000)});
            if(!r.ok)return json({ok:false,error:"Gagal mengambil daftar akun Member: "+(await r.text()).slice(0,350)},502);
            const payload=await r.json(),users=payload.users||[],ids=users.map(x=>x.id);
            let roles=[];
            if(ids.length){const q=new URL("/rest/v1/staff_roles",ctx.supabaseUrl);q.searchParams.set("select","user_id,role,is_active");q.searchParams.set("user_id","in.("+ids.join(",")+")");const rr=await fetch(q,{headers,signal:AbortSignal.timeout(8000)});if(!rr.ok)return json({ok:false,error:"Gagal memeriksa peran akun."},502);roles=await rr.json();}
            const roleMap=Object.fromEntries(roles.map(x=>[x.user_id,x]));
            return json({ok:true,members:users.filter(x=>!roleMap[x.id]).map(x=>({id:x.id,email:x.email||"",fullName:x.user_metadata?.full_name||"",whatsapp:x.user_metadata?.whatsapp||"",createdAt:x.created_at||null,lastSignInAt:x.last_sign_in_at||null,emailConfirmedAt:x.email_confirmed_at||null,bannedUntil:x.banned_until||null})),page,hasMore:users.length===100});
          }
          if (url.pathname === "/api/owner/members" && request.method === "PATCH") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Hanya Owner yang dapat mengubah status Member."},403);
            const body=await request.json(),id=String(body.userId||"");
            if(!/^[0-9a-f-]{36}$/i.test(id)||typeof body.isActive!=="boolean"||id===ctx.user.id)return json({ok:false,error:"Data akun tidak valid."},400);
            const q=new URL("/auth/v1/admin/users/"+id,ctx.supabaseUrl);
            const r=await fetch(q,{method:"PUT",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({ban_duration:body.isActive?"none":"876000h"}),signal:AbortSignal.timeout(10000)});
            if(!r.ok)return json({ok:false,error:"Gagal mengubah status akun: "+(await r.text()).slice(0,350)},502);
            return json({ok:true});
          }
          if (url.pathname === "/api/owner/members/reset-password" && request.method === "POST") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Hanya Owner yang dapat mengirim reset password."},403);
            const body=await request.json(),email=String(body.email||"").trim().toLowerCase();
            if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return json({ok:false,error:"Email tidak valid."},400);
            const r=await fetch(new URL("/auth/v1/recover?redirect_to="+encodeURIComponent(new URL("/",request.url).toString()),ctx.supabaseUrl),{method:"POST",headers:{apikey:ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({email}),signal:AbortSignal.timeout(10000)});
            if(!r.ok)return json({ok:false,error:"Permintaan reset password gagal diproses."},502);
            return json({ok:true,message:"Jika email terdaftar, tautan reset password akan dikirim."});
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
          if (url.pathname === "/api/owner/website-settings/reset-data" && request.method === "POST") {
            if (ctx.staff.role !== "owner") return json({ok:false,error:"Reset data hanya dapat dilakukan Owner."},403);
            let body={};try{body=await request.json();}catch{return json({ok:false,error:"Konfirmasi reset tidak valid."},400);}
            if (body.confirmation !== "RESET SWEBE") return json({ok:false,error:"Ketik RESET SWEBE untuk mengonfirmasi."},400);
            const reset=await fetch(new URL("/rest/v1/rpc/reset_swebe_operational_data",ctx.supabaseUrl),{
              method:"POST",
              headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},
              body:"{}",
              signal:AbortSignal.timeout(20000)
            });
            if(!reset.ok){const detail=await reset.text();return json({ok:false,error:"Reset gagal. Tidak ada konfirmasi penghapusan dari database.",details:detail.slice(0,600),upstreamStatus:reset.status},502);}
            const counts=await reset.json();
            return json({ok:true,counts,message:"Data operasional berhasil direset. Event, sesi, akun, pengaturan, dan konfigurasi tetap dipertahankan."});
          }
          if (url.pathname === "/api/owner/website-settings/config" && request.method === "PUT") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Pengaturan website hanya untuk Owner."},403);
            const body=await request.json();
            const allowed=["brandName","announcementEnabled","announcementTitle","announcementText","showOffline","showScrim","showCommunity","showShop","showAbout","communityBoyolaliUrl","scrimGroupUrl","channelUrl","adminChatUrl","seoTitle","seoDescription","footerText","maintenanceEnabled","maintenanceMessage"];
            const config={};
            for(const key of allowed){const value=body[key];if(typeof value==="boolean")config[key]=value;else if(typeof value==="string"){if(value.length>2000)return json({ok:false,error:"Teks pengaturan terlalu panjang: "+key},400);config[key]=value.trim();}else return json({ok:false,error:"Nilai pengaturan tidak valid: "+key},400);}
            for(const key of ["communityBoyolaliUrl","scrimGroupUrl","channelUrl","adminChatUrl"]){if(config[key]&&!/^https:\/\//i.test(config[key]))return json({ok:false,error:"Tautan harus menggunakan HTTPS: "+key},400);}
            const table=new URL("/rest/v1/portal_settings",ctx.supabaseUrl);table.searchParams.set("on_conflict","key");
            const r=await fetch(table,{method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({key:"portal_config",value:config,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(8000)});
            if(!r.ok)return json({ok:false,error:"Gagal menyimpan konfigurasi website: "+(await r.text()).slice(0,300)},502);
            return json({ok:true,config});
          }
          if (url.pathname === "/api/owner/website-settings" && (request.method === "GET" || request.method === "PUT")) {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Pengaturan website hanya untuk Owner."},403);
            const table=new URL("/rest/v1/portal_settings",ctx.supabaseUrl);
            if(request.method==="GET"){
              table.searchParams.set("select","key,value,updated_at");table.searchParams.set("key","eq.offline_event_layout");
              const r=await fetch(table,{headers,signal:AbortSignal.timeout(8000)});
              if(!r.ok){const d=await r.text();if(/portal_settings|does not exist/i.test(d))return json({ok:true,settingsSchemaReady:false,layout:{desktop:3,mobile:3}});return json({ok:false,error:"Gagal memuat pengaturan website: "+d.slice(0,250)},502);}
              const rows=await r.json();
              const cr=await fetch(new URL("/rest/v1/portal_settings?select=value&key=eq.portal_config",ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(8000)});
              if(!cr.ok)return json({ok:false,error:"Gagal memuat konfigurasi website."},502);
              const configs=await cr.json();return json({ok:true,settingsSchemaReady:true,layout:rows[0]?.value||{desktop:3,mobile:3},config:configs[0]?.value||{}});
            }
            const body=await request.json(),desktop=body.desktop==="auto"?"auto":Number(body.desktop),mobile=body.mobile==="auto"?"auto":Number(body.mobile);
            if(!["auto",3,4,6].includes(desktop)||!["auto",1,2,3,4,5,6].includes(mobile))return json({ok:false,error:"Pilihan kolom desktop atau HP tidak valid."},400);
            const value={desktop,mobile};table.searchParams.set("on_conflict","key");
            const r=await fetch(table,{method:"POST",headers:{...headers,Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({key:"offline_event_layout",value,updated_at:new Date().toISOString()}),signal:AbortSignal.timeout(8000)});
            if(!r.ok)return json({ok:false,error:"Gagal menyimpan pengaturan: "+(await r.text()).slice(0,250)},502);
            return json({ok:true,settingsSchemaReady:true,layout:value});
          }
          if (url.pathname.startsWith("/api/owner/offline/") && ctx.staff.role !== "owner") return json({ok:false,error:"Fitur Tour Offline hanya dapat dikelola Owner."},403);
          if (url.pathname === "/api/owner/offline/poster" && request.method === "POST") {
            // Accept the image as a raw request body. This avoids multipart
            // parsing differences across browsers and Cloudflare Worker runtimes.
            const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
            const allowed = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
            if (!allowed[contentType]) return json({ok:false,error:"Format poster harus JPG, PNG, atau WEBP."},400);
            const declaredSize = Number(request.headers.get("content-length") || 0);
            if (declaredSize > 5*1024*1024) return json({ok:false,error:"Ukuran poster maksimal 5 MB."},413);
            const bytes = await request.arrayBuffer();
            if (bytes.byteLength < 1 || bytes.byteLength > 5*1024*1024) return json({ok:false,error:"Ukuran poster harus 1 byte sampai 5 MB."},400);
            const key = crypto.randomUUID()+"."+allowed[contentType];
            const objectUrl = new URL("/storage/v1/object/offline-posters/"+key,ctx.supabaseUrl);
            const uploaded = await fetch(objectUrl,{method:"POST",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":contentType,"x-upsert":"false"},body:bytes,signal:AbortSignal.timeout(20000)});
            if (!uploaded.ok) return json({ok:false,error:"Upload poster ke Supabase Storage gagal: "+(await uploaded.text()).slice(0,350)},502);
            const publicUrl = new URL("/storage/v1/object/public/offline-posters/"+key,ctx.supabaseUrl).toString();
            return json({ok:true,url:publicUrl,path:key},201);
          }
          if (url.pathname === "/api/owner/offline/events" && request.method === "GET") {
            await syncExpiredOfflinePayments(ctx.supabaseUrl,ctx.secretKey);
            const q=new URL("/rest/v1/offline_events",ctx.supabaseUrl);
            q.searchParams.set("select","*"); q.searchParams.set("order","created_at.desc"); q.searchParams.set("limit","100");
            const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});
            if(!r.ok){const d=await r.text();return json({ok:false,error:"Gagal memuat turnamen offline: "+d.slice(0,400)},502);}
            const events=await r.json();
            const ids=events.map(e=>e.id);
            let modes=[], registrations=[], payments=[];
            if(ids.length){
              const inIds="in.("+ids.join(",")+")";
              const [mr,rr,pr]=await Promise.all([
                fetch(new URL("/rest/v1/offline_event_modes?select=*&event_id="+encodeURIComponent(inIds),ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(10000)}),
                fetch(new URL("/rest/v1/offline_registrations?select=id,event_id,event_mode_id,status,fee_amount&event_id="+encodeURIComponent(inIds),ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(10000)}),
                fetch(new URL("/rest/v1/offline_payments?select=id,event_id,amount,status&event_id="+encodeURIComponent(inIds),ctx.supabaseUrl),{headers,signal:AbortSignal.timeout(10000)})
              ]);
              if(!mr.ok||!rr.ok||!pr.ok)throw new Error("Gagal memuat ringkasan mode, peserta, atau pembayaran offline.");
              modes=await mr.json();registrations=await rr.json();payments=await pr.json();
            }
            return json({ok:true,events:events.map(e=>({...e,modes:modes.filter(m=>m.event_id===e.id).map(m=>({...m,registered_slots:registrations.filter(x=>x.event_mode_id===m.id&&["pending","confirmed"].includes(x.status)).length,paid_slots:registrations.filter(x=>x.event_mode_id===m.id&&x.status==="confirmed").length})),registration_count:registrations.filter(x=>x.event_id===e.id).length,paid_revenue:payments.filter(x=>x.event_id===e.id&&x.status==="paid").reduce((s,p)=>s+Number(p.total_amount||p.amount||0),0)}))});
          }
          if (url.pathname === "/api/owner/offline/events" && request.method === "POST") {
            const body=await request.json();
            const title=String(body.title||"").trim(), description=String(body.description||"").trim(), location=String(body.location||"").trim();
            const fee=Number(body.registrationFee), eventDate=String(body.eventDate||"");
            const modes=Array.isArray(body.modes)?body.modes:[];
            if(title.length<3||title.length>120||!Number.isSafeInteger(fee)||fee<1||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(eventDate)||!modes.length||modes.length>2) return json({ok:false,error:"Nama, tanggal, harga, dan minimal satu mode turnamen wajib diisi."},400);
            const normalized=[];
            for(const m of modes){
              const mode=String(m.mode||"").toUpperCase(), max=Number(m.maxSlots), multi=mode==="CS"&&!!m.allowMultiSlot, perTeam=multi?Number(m.maxSlotsPerTeam):1, link=String(m.whatsappGroupUrl||"").trim();
              if(!["BR","CS"].includes(mode)||!Number.isSafeInteger(max)||max<1||!Number.isSafeInteger(perTeam)||perTeam<1||perTeam>max||(mode==="BR"&&(m.allowMultiSlot||perTeam!==1))||(link&&(!/^https:\/\/(chat\.)?whatsapp\.com\//i.test(link)||link.length>500))) return json({ok:false,error:"Pengaturan mode, kuota, multi-slot, atau link WhatsApp tidak valid."},400);
              normalized.push({mode,max_slots:max,allow_multi_slot:multi,max_slots_per_team:perTeam,whatsapp_group_url:link||null});
            }
            if(new Set(normalized.map(x=>x.mode)).size!==normalized.length)return json({ok:false,error:"Mode turnamen tidak boleh duplikat."},400);
            const create=await fetch(new URL("/rest/v1/offline_events",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify({title,description:description||null,poster_url:String(body.posterUrl||"").trim()||null,event_date:eventDate,location:location||null,registration_fee:fee,allow_dp:!!body.allowDp,status:body.status==="open"?"open":"draft",created_by:ctx.user.id}),signal:AbortSignal.timeout(10000)});
            if(!create.ok){const d=await create.text();return json({ok:false,error:"Gagal membuat turnamen: "+d.slice(0,500)},502);}
            const event=(await create.json())[0];
            const modeCreate=await fetch(new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(normalized.map(m=>({...m,event_id:event.id}))),signal:AbortSignal.timeout(10000)});
            if(!modeCreate.ok){const d=await modeCreate.text();await fetch(new URL("/rest/v1/offline_events?id=eq."+event.id,ctx.supabaseUrl),{method:"DELETE",headers});return json({ok:false,error:"Turnamen dibuat tetapi pengaturan mode gagal disimpan: "+d.slice(0,400)},502);}
            return json({ok:true,event,modes:await modeCreate.json()},201);
          }
          if (url.pathname === "/api/owner/offline/events" && request.method === "PATCH") {
            const body=await request.json(), id=String(body.id||"");
            if(!/^[0-9a-f-]{36}$/i.test(id))return json({ok:false,error:"ID turnamen tidak valid."},400);
            const patch={};
            if(body.title!==undefined)patch.title=String(body.title).trim();
            if(body.description!==undefined)patch.description=String(body.description).trim()||null;
            if(body.posterUrl!==undefined)patch.poster_url=String(body.posterUrl).trim()||null;
            if(body.eventDate!==undefined)patch.event_date=body.eventDate;
            if(body.location!==undefined)patch.location=String(body.location).trim()||null;
            if(body.registrationFee!==undefined){const n=Number(body.registrationFee);if(!Number.isSafeInteger(n)||n<1)return json({ok:false,error:"Harga pendaftaran tidak valid."},400);patch.registration_fee=n;}
            if(body.allowDp!==undefined)patch.allow_dp=!!body.allowDp;
            if(body.status!==undefined&&!["draft","open","closed","completed","cancelled"].includes(body.status))return json({ok:false,error:"Status turnamen tidak valid."},400);else if(body.status!==undefined)patch.status=body.status;
            if(body.homepageVisible!==undefined)patch.is_homepage_visible=!!body.homepageVisible;
            if(body.archived!==undefined)patch.is_archived=!!body.archived;
            if(body.archived===true)patch.is_homepage_visible=false;
            if(Object.keys(patch).length){const u=new URL("/rest/v1/offline_events",ctx.supabaseUrl);u.searchParams.set("id","eq."+id);const r=await fetch(u,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(patch),signal:AbortSignal.timeout(10000)});if(!r.ok)return json({ok:false,error:"Gagal memperbarui turnamen: "+(await r.text()).slice(0,400)},502);}
            if(Array.isArray(body.modes)){
              const existingUrl=new URL("/rest/v1/offline_registrations",ctx.supabaseUrl);existingUrl.searchParams.set("select","event_mode_id");existingUrl.searchParams.set("event_id","eq."+id);existingUrl.searchParams.set("limit","1");
              const er=await fetch(existingUrl,{headers,signal:AbortSignal.timeout(8000)});if(!er.ok)return json({ok:false,error:"Gagal memeriksa pendaftar sebelum mengubah mode."},502);
              const hasRegistrations=(await er.json()).length>0;
              const currentUrl=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);currentUrl.searchParams.set("select","id,mode");currentUrl.searchParams.set("event_id","eq."+id);
              const cr=await fetch(currentUrl,{headers,signal:AbortSignal.timeout(8000)});if(!cr.ok)return json({ok:false,error:"Gagal membaca mode turnamen."},502);
              const current=await cr.json();
              for(const m of body.modes){
                const mode=String(m.mode||"").toUpperCase(),max=Number(m.maxSlots),multi=mode==="CS"&&!!m.allowMultiSlot,per=multi?Number(m.maxSlotsPerTeam):1,link=String(m.whatsappGroupUrl||"").trim();
                if(!["BR","CS"].includes(mode)||!Number.isSafeInteger(max)||max<1||!Number.isSafeInteger(per)||per<1||per>max||(mode==="BR"&&(m.allowMultiSlot||per!==1))||(link&&(!/^https:\/\/(chat\.)?whatsapp\.com\//i.test(link)||link.length>500)))return json({ok:false,error:"Pengaturan mode tidak valid."},400);
                const old=current.find(x=>x.mode===mode);
                if(old){const u=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);u.searchParams.set("id","eq."+old.id);const r=await fetch(u,{method:"PATCH",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({max_slots:max,allow_multi_slot:multi,max_slots_per_team:per,whatsapp_group_url:link||null}),signal:AbortSignal.timeout(8000)});if(!r.ok)return json({ok:false,error:"Gagal memperbarui mode: "+(await r.text()).slice(0,300)},502);}
                else {if(hasRegistrations)return json({ok:false,error:"Mode baru tidak dapat ditambahkan setelah pendaftaran dimulai."},409);const r=await fetch(new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl),{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify({event_id:id,mode,max_slots:max,allow_multi_slot:multi,max_slots_per_team:per,whatsapp_group_url:link||null}),signal:AbortSignal.timeout(8000)});if(!r.ok)return json({ok:false,error:"Gagal menambahkan mode."},502);}
              }
              const removed=current.filter(x=>!body.modes.some(m=>String(m.mode).toUpperCase()===x.mode));
              if(removed.length&&hasRegistrations)return json({ok:false,error:"Mode yang sudah memiliki pendaftar tidak dapat dihapus."},409);
              for(const old of removed){const u=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);u.searchParams.set("id","eq."+old.id);await fetch(u,{method:"DELETE",headers});}
            }
            return json({ok:true});
          }
          if (url.pathname === "/api/owner/offline/registrations" && request.method === "GET") {
             await syncExpiredOfflinePayments(ctx.supabaseUrl,ctx.secretKey);
            const q=new URL("/rest/v1/offline_registrations",ctx.supabaseUrl);q.searchParams.set("select","*");q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","500");
            if(url.searchParams.get("eventId"))q.searchParams.set("event_id","eq."+url.searchParams.get("eventId"));
            if(url.searchParams.get("mode"))q.searchParams.set("event_mode_id","eq."+url.searchParams.get("mode"));
            const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)return json({ok:false,error:"Gagal memuat data peserta offline: "+(await r.text()).slice(0,400)},502);
            const rows=await r.json();
            const modeIds=[...new Set(rows.map(x=>x.event_mode_id))],paymentOrders=[...new Set(rows.map(x=>x.order_id))];
            let modes=[],payments=[];
            if(modeIds.length){const u=new URL("/rest/v1/offline_event_modes",ctx.supabaseUrl);u.searchParams.set("select","id,mode");u.searchParams.set("id","in.("+modeIds.join(",")+")");const z=await fetch(u,{headers});if(z.ok)modes=await z.json();}
            if(paymentOrders.length){const u=new URL("/rest/v1/offline_payments",ctx.supabaseUrl);u.searchParams.set("select","order_id,status,amount,total_amount,provider_reference,invoice_code,paid_at");u.searchParams.set("order_id","in.("+paymentOrders.join(",")+")");const z=await fetch(u,{headers});if(z.ok)payments=await z.json();}
            const modeMap=Object.fromEntries(modes.map(x=>[x.id,x.mode])),payMap=Object.fromEntries(payments.map(x=>[x.order_id,x]));
            return json({ok:true,registrations:rows.map(x=>({...x,mode:modeMap[x.event_mode_id]||"—",payment:payMap[x.order_id]||null}))});
          }
          if (url.pathname === "/api/owner/offline/payments" && request.method === "GET") {
             await syncExpiredOfflinePayments(ctx.supabaseUrl,ctx.secretKey);
            const q=new URL("/rest/v1/offline_payments",ctx.supabaseUrl);q.searchParams.set("select","*");q.searchParams.set("order","created_at.desc");q.searchParams.set("limit","500");
            if(url.searchParams.get("eventId"))q.searchParams.set("event_id","eq."+url.searchParams.get("eventId"));
            const r=await fetch(q,{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)return json({ok:false,error:"Gagal memuat pembayaran offline: "+(await r.text()).slice(0,400)},502);
            const payments=await r.json();const ids=payments.map(x=>x.order_id).filter(Boolean);let installments=[];if(ids.length){const iu=new URL("/rest/v1/offline_payment_installments",ctx.supabaseUrl);iu.searchParams.set("select","*");iu.searchParams.set("order_id","in.("+[...new Set(ids)].join(",")+")");iu.searchParams.set("order","created_at.desc");const ir=await fetch(iu,{headers,signal:AbortSignal.timeout(10000)});if(!ir.ok)return json({ok:false,error:"Gagal memuat riwayat DP/pelunasan."},502);installments=await ir.json();}return json({ok:true,payments,installments});
          }
          if (url.pathname === "/api/owner/offline/payments/manual-confirm" && request.method === "POST") {
            if(ctx.staff.role!=="owner")return json({ok:false,error:"Konfirmasi pembayaran manual hanya dapat dilakukan Owner."},403);
            const body=await request.json().catch(()=>({}));
            const installmentId=String(body.installmentId||"");
            if(installmentId){
              if(!/^[0-9a-f-]{36}$/i.test(installmentId))return json({ok:false,error:"ID cicilan tidak valid."},400);
              const confirmed=await fetch(new URL("/rest/v1/rpc/owner_confirm_offline_installment",ctx.supabaseUrl),{method:"POST",headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},body:JSON.stringify({p_installment_id:installmentId,p_owner_user_id:ctx.user.id}),signal:AbortSignal.timeout(12000)});
              if(!confirmed.ok)return json({ok:false,error:"Konfirmasi DP/pelunasan gagal: "+(await confirmed.text()).replace(/[{}"]/g," ").slice(0,450)},confirmed.status===400?409:502);
              return json({ok:true,result:await confirmed.json(),message:"Pembayaran bertahap berhasil dikonfirmasi manual."});
            }
            const orderId=String(body.orderId||"");
            if(!/^[0-9a-f-]{36}$/i.test(orderId))return json({ok:false,error:"ID invoice tidak valid."},400);
            const confirmed=await fetch(new URL("/rest/v1/rpc/owner_confirm_offline_payment",ctx.supabaseUrl),{
              method:"POST",
              headers:{apikey:ctx.secretKey,authorization:"Bearer "+ctx.secretKey,"content-type":"application/json"},
              body:JSON.stringify({p_order_id:orderId,p_owner_user_id:ctx.user.id}),
              signal:AbortSignal.timeout(12000)
            });
            if(!confirmed.ok){
              const detail=await confirmed.text();
              return json({ok:false,error:"Konfirmasi manual gagal: "+detail.replace(/[{}"]/g," ").slice(0,500)},confirmed.status===400?409:502);
            }
            return json({ok:true,result:await confirmed.json(),message:"Pembayaran berhasil dikonfirmasi secara manual."});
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
