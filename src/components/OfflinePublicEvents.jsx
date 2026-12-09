import React,{useEffect,useMemo,useState} from "react";
import {QRCodeSVG} from "qrcode.react";
import {supabase} from "../lib/supabase.js";

const rupiah=n=>"Rp"+Number(n||0).toLocaleString("id-ID");
const box={background:"#0d1724",border:"1px solid #293b50",borderRadius:13,padding:16,color:"#edf4fb"};
const input={width:"100%",boxSizing:"border-box",padding:11,border:"1px solid #30445b",borderRadius:8,background:"#09131f",color:"#edf4fb"};
const primary={padding:"11px 16px",border:0,borderRadius:8,background:"#28d99d",color:"#062017",fontWeight:900,cursor:"pointer"};
const outline={...primary,background:"#172536",color:"#cbd8e5",border:"1px solid #33485e"};
export default function OfflinePublicEvents(){
 const [events,setEvents]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [layout,setLayout]=useState({desktop:3,mobile:3});
 const [selected,setSelected]=useState(null),[mode,setMode]=useState(null),[team,setTeam]=useState(""),[captain,setCaptain]=useState(""),[wa,setWa]=useState(""),[slots,setSlots]=useState(1);
 const [busy,setBusy]=useState(false),[checking,setChecking]=useState(false),[now,setNow]=useState(Date.now()),[posterPreview,setPosterPreview]=useState(null),[message,setMessage]=useState(""),[order,setOrder]=useState(null),[paid,setPaid]=useState(false),[group,setGroup]=useState(null),[paymentStatus,setPaymentStatus]=useState("");
 const [expandedEvents,setExpandedEvents]=useState({});
 const load=async()=>{const r=await fetch("/api/public/offline/events",{cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Gagal memuat turnamen.");setEvents(d.events||[]);setLayout(d.layout||{desktop:3,mobile:3});};
 useEffect(()=>{load().catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
 const check=async(manual=false)=>{if(!order||checking)return;setChecking(true);if(manual)setMessage("");try{const q=new URLSearchParams({orderId:order.id});if(order.accessCode)q.set("guestCode",order.accessCode);const auth=await supabase.auth.getSession();const r=await fetch("/api/public/offline/payment-status?"+q,{headers:auth.data.session?{authorization:"Bearer "+auth.data.session.access_token}:{},cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Status pembayaran belum tersedia.");setPaymentStatus(d.status);if(d.expiresAt)setInvoice(v=>({...v,expiresAt:d.expiresAt}));if(d.paid){setPaid(true);setGroup(d.whatsappGroupUrl||null);setOrder(v=>({...v,registrations:d.registrations||v.registrations}));}else if(manual)setMessage(d.status==="expired"?"Invoice sudah kedaluwarsa. Silakan buat pendaftaran baru.":"Pembayaran belum terdeteksi. Jika sudah membayar, tunggu sebentar lalu periksa kembali.");}catch(e){setMessage(e.message);}finally{setChecking(false);}};
 useEffect(()=>{if(!order||paid)return;const timer=setInterval(()=>check(false),5000);return()=>clearInterval(timer);},[order?.id,paid]);
 useEffect(()=>{if(!invoice?.expiresAt||paid)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[invoice?.expiresAt,paid]);
 const remainingMs=invoice?.expiresAt?Math.max(0,new Date(invoice.expiresAt).getTime()-now):null;
 const countdown=remainingMs===null?null:[Math.floor(remainingMs/60000),Math.floor((remainingMs%60000)/1000)].map(n=>String(n).padStart(2,"0")).join(":");
 const begin=(event,m)=>{setSelected(event);setMode(m);setSlots(1);setMessage("");setOrder(null);setInvoice(null);setPaid(false);setGroup(null);setPaymentStatus("");};
 const submit=async e=>{e.preventDefault();setBusy(true);setMessage("");try{const auth=await supabase.auth.getSession();const r=await fetch("/api/public/offline/register",{method:"POST",headers:{"content-type":"application/json",...(auth.data.session?{authorization:"Bearer "+auth.data.session.access_token}:{})},body:JSON.stringify({eventId:selected.id,modeId:mode.id,teamName:team,captainName:captain,whatsapp:wa,slots:Number(slots)})});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Pendaftaran gagal.");setOrder(d.order);setInvoice(d.invoice);}catch(e){setMessage(e.message);}finally{setBusy(false);}};
 const [invoice,setInvoice]=useState(null);
 const close=()=>{setSelected(null);setMode(null);setOrder(null);setInvoice(null);setPaid(false);setMessage("");};
 const dateLabel=d=>{if(!d)return "Tanggal menyusul";const raw=String(d);const parsed=/^\\d{4}-\\d{2}-\\d{2}$/.test(raw)?new Date(raw+"T12:00:00+07:00"):new Date(raw);return Number.isNaN(parsed.getTime())?"Tanggal belum valid":parsed.toLocaleDateString("id-ID",{timeZone:"Asia/Jakarta",day:"numeric",month:"long",year:"numeric"});};
 return <section className="portal-extra section" id="offline"><div className="container">
  <div className="section-heading"><div><div className="eyebrow">EVENT KOMUNITAS · KFF BOYOLALI</div><h2>INFO OFFLINE <span>BYL</span></h2><p className="muted">Pilih turnamen, mode pertandingan, lalu daftarkan tim secara online.</p></div><button style={outline} onClick={()=>load().catch(e=>setError(e.message))}>Muat ulang</button></div>
  {loading&&<p className="muted">Memuat turnamen offline...</p>}{error&&<p className="form-note">{error}</p>}
  {!loading&&!error&&!events.length&&<div style={box}>Belum ada turnamen offline yang membuka pendaftaran. Silakan cek kembali nanti.</div>}
  <style>{`.offline-event-grid{display:grid;grid-template-columns:repeat(${layout.desktop==="auto"?"auto-fit":layout.desktop},${layout.desktop==="auto"?"minmax(210px,1fr)":"minmax(0,1fr)"});gap:15px}@media(max-width:650px){.offline-event-grid{grid-template-columns:repeat(${layout.mobile==="auto"?"auto-fit":layout.mobile},${layout.mobile==="auto"?"minmax(150px,1fr)":"minmax(0,1fr)"});gap:9px}.offline-event-grid article{min-width:0}.offline-event-grid article img{object-fit:contain}}@media(max-width:650px){
.offline-event-grid{gap:10px!important;align-items:stretch}
.offline-event-card{border-radius:12px!important;min-width:0!important;box-shadow:0 8px 22px rgba(0,0,0,.18)}
.offline-event-card>div:first-child{padding:8px 9px!important;font-size:8px!important;letter-spacing:.6px!important;line-height:1.3}
.offline-event-card>button[aria-label^="Lihat poster"]{height:116px!important}
.offline-event-card>div:has(>.offline-event-card-body){padding:9px!important}
.offline-event-card .eyebrow{font-size:8px!important;letter-spacing:.6px!important;line-height:1.25}
.offline-event-title{font-size:clamp(12px,3.1vw,16px)!important;line-height:1.2!important;overflow-wrap:anywhere;margin:5px 0!important}
.offline-event-description{font-size:10px!important;line-height:1.35!important;margin:5px 0 8px!important;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.offline-event-card-body>button{font-size:9px!important;padding:7px 6px!important;margin:3px 0 8px!important;justify-content:center!important}
.offline-event-card-body>b{font-size:12px!important}
.offline-event-modes{gap:6px!important;margin-top:8px!important}
.offline-event-modes>div{padding:7px!important;gap:5px!important;border-radius:8px!important}
.offline-event-modes>div>div{font-size:10px!important;align-items:flex-start!important;flex-direction:column!important;gap:2px!important}
.offline-event-modes>div>small{font-size:9px!important;line-height:1.25}
.offline-event-modes button{padding:8px 5px!important;font-size:10px!important;border-radius:7px!important}
}
@media(max-width:390px){
.offline-event-grid{gap:7px!important}
.offline-event-card>button[aria-label^="Lihat poster"]{height:94px!important}
.offline-event-card-body{padding:7px!important}
.offline-event-modes>div>div{font-size:9px!important}
.offline-event-modes button{font-size:9px!important}
}`}</style>
  <div className="offline-event-grid">
   {events.map(event=><article key={event.id} className="offline-event-card" style={{...box,overflow:"hidden",padding:0}}>
    <div style={{padding:"11px 15px",background:"#0a1824",borderBottom:"1px solid #263c4d",color:"#42dfad",fontSize:10,fontWeight:900,letterSpacing:1.2}}>
      {event.modes?.length ? event.modes.map(m=>m.mode==="BR"?"BATTLE ROYALE":"CLASH SQUAD").join(" × ") : "TURNAMEN OFFLINE"}
    </div>
    {event.poster_url?<button type="button" onClick={()=>setPosterPreview({url:event.poster_url,title:event.title})} aria-label={"Lihat poster "+event.title} style={{display:"block",width:"100%",height:230,padding:0,border:0,background:"#08121e",cursor:"zoom-in",overflow:"hidden"}}><img src={event.poster_url} alt={"Poster "+event.title} loading="lazy" style={{display:"block",width:"100%",height:"100%",objectFit:"contain"}}/><span style={{display:"block",position:"relative",marginTop:-25,textAlign:"right",padding:"4px 9px",fontSize:11,color:"#fff",textShadow:"0 1px 4px #000"}}>Klik untuk perbesar</span></button>:<div style={{height:170,display:"grid",placeItems:"center",background:"linear-gradient(135deg,#1d2b48,#103c3a)",fontFamily:"'Barlow Condensed',sans-serif",fontSize:34,fontWeight:900,textAlign:"center"}}>{event.title}</div>}
    <div className="offline-event-card-body" style={{padding:16}}>
      <div className="eyebrow">PENDAFTARAN DIBUKA</div>
      <h3 className="offline-event-title" style={{margin:"8px 0",color:"#edf4fb"}}>{event.title}</h3>
      {event.description&&<p className="offline-event-description" style={{fontSize:12,color:"#a9bacb",lineHeight:1.7,margin:"7px 0 14px"}}>{event.description}</p>}
      <button type="button" onClick={()=>setExpandedEvents(v=>({...v,[event.id]:!v[event.id]}))} aria-expanded={expandedEvents[event.id]!==false} style={{...outline,width:"100%",display:"flex",justifyContent:"space-between",alignItems:"center",margin:"4px 0 14px"}}>
        {expandedEvents[event.id]===false?"LIHAT DETAIL EVENT":"SEMBUNYIKAN DETAIL"} <span>{expandedEvents[event.id]===false?"＋":"−"}</span>
      </button>
      {expandedEvents[event.id]!==false&&<div style={{padding:"3px 4px 12px",color:"#c3d1df",fontSize:12,lineHeight:2}}>
        <div>🗓 {dateLabel(event.event_date)}</div><div>📍 {event.location||"Lokasi menyusul"}</div>
        <div>🎮 Mode: {event.modes?.map(m=>m.mode==="BR"?"Battle Royale":"Clash Squad").join(" × ")||"Menyusul"}</div>
      </div>}
      <b style={{color:"#56e6b1"}}>{rupiah(event.registration_fee)} / slot</b>
      <div className="offline-event-modes" style={{display:"grid",gap:9,marginTop:14}}>{event.modes.map(m=><div key={m.id} style={{background:"#142234",borderRadius:9,padding:11,display:"grid",gap:7}}><div style={{display:"flex",justifyContent:"space-between",gap:8}}><b>{m.mode==="BR"?"Battle Royale":"Clash Squad"}</b><small>{m.registered_slots}/{m.max_slots} slot</small></div><small style={{color:"#92a7bb"}}>{m.remaining_slots} slot tersisa{m.mode==="CS"&&m.allow_multi_slot?" · Multi-slot maks. "+m.max_slots_per_team:""}</small><button style={primary} disabled={!m.remaining_slots} onClick={()=>begin(event,m)}>{m.remaining_slots?"Daftar "+m.mode:"Slot Penuh"}</button></div>)}</div>
    </div>
  </article>)}
  </div>
  {posterPreview&&<div role="dialog" aria-modal="true" aria-label={"Preview poster "+posterPreview.title} onClick={()=>setPosterPreview(null)} onKeyDown={e=>{if(e.key==="Escape")setPosterPreview(null);}} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,.92)",display:"flex",alignItems:"center",justifyContent:"center",padding:16,cursor:"zoom-out"}}><button type="button" onClick={()=>setPosterPreview(null)} aria-label="Tutup preview poster" style={{position:"fixed",top:16,right:16,zIndex:1,border:"1px solid #526176",borderRadius:9,padding:"10px 14px",background:"#172536",color:"#fff",fontWeight:800,cursor:"pointer"}}>✕ Tutup</button><img src={posterPreview.url} alt={"Poster "+posterPreview.title} onClick={e=>e.stopPropagation()} style={{display:"block",maxWidth:"min(100%,900px)",maxHeight:"88vh",width:"auto",height:"auto",objectFit:"contain",borderRadius:10,boxShadow:"0 12px 50px rgba(0,0,0,.5)",cursor:"default"}}/></div>}
  {selected&&<div role="dialog" aria-modal="true" style={{position:"fixed",inset:0,zIndex:2000,background:"rgba(2,8,15,.82)",display:"grid",placeItems:"center",padding:14,overflowY:"auto"}}><div style={{...box,width:"min(520px,100%)",maxHeight:"92vh",overflowY:"auto"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center"}}><div><small className="eyebrow">PENDAFTARAN TOUR OFFLINE</small><h3 style={{margin:"6px 0"}}>{selected.title}</h3></div><button style={outline} onClick={close}>Tutup</button></div>
   {!order?<form onSubmit={submit} style={{display:"grid",gap:12,marginTop:16}}><div style={{background:"#142234",padding:12,borderRadius:8}}><b>{mode.mode==="BR"?"Battle Royale":"Clash Squad"}</b><p style={{fontSize:12,color:"#a9bacb"}}>{rupiah(selected.registration_fee)} per slot · {mode.remaining_slots} slot tersedia</p></div>
    <label style={{display:"grid",gap:6,fontSize:12}}>Nama tim<input style={input} value={team} onChange={e=>setTeam(e.target.value)} minLength={2} maxLength={60} required/></label>
    <label style={{display:"grid",gap:6,fontSize:12}}>Nama kapten<input style={input} value={captain} onChange={e=>setCaptain(e.target.value)} minLength={2} maxLength={60} required/></label>
    <label style={{display:"grid",gap:6,fontSize:12}}>Nomor WhatsApp<input style={input} value={wa} onChange={e=>setWa(e.target.value)} minLength={9} maxLength={20} required inputMode="tel"/></label>
    {mode.mode==="CS"&&mode.allow_multi_slot&&<label style={{display:"grid",gap:6,fontSize:12}}>Jumlah slot<select style={input} value={slots} onChange={e=>setSlots(Number(e.target.value))}>{Array.from({length:Math.min(mode.max_slots_per_team,mode.remaining_slots)},(_,i)=>i+1).map(n=><option key={n} value={n}>{n} slot · {rupiah(selected.registration_fee*n)}</option>)}</select></label>}
    <p style={{fontSize:11,color:"#91a5b9"}}>Total pembayaran: <b style={{color:"#57e8b3"}}>{rupiah(selected.registration_fee*slots)}</b>. Satu pesanan menggunakan satu invoice QRIS.</p>
    {message&&<p className="form-note">{message}</p>}<button style={primary} disabled={busy}>{busy?"Memproses...":"Daftar & Buat Invoice QRIS"}</button>
   </form>:<div style={{display:"grid",gap:12,marginTop:16,textAlign:"center"}}><div className="eyebrow">{paid?"PEMBAYARAN BERHASIL":"MENUNGGU PEMBAYARAN"}</div><h3>{paid?"Pendaftaran terkonfirmasi":"Selesaikan pembayaran QRIS"}</h3><b>{invoice?.invoice}</b><p className="muted">Total: {rupiah(invoice?.totalAmount)} · {order.slots} slot</p>{!paid&&invoice?.qrisPayload&&<><div style={{background:"#142234",border:"1px solid #30445b",borderRadius:9,padding:"10px 14px",display:"grid",gap:4}}><small style={{color:"#9eb2c7",fontWeight:800,letterSpacing:".08em"}}>SISA WAKTU PEMBAYARAN</small><strong style={{fontSize:25,fontVariantNumeric:"tabular-nums",color:remainingMs===0?"#ff8f8f":"#55e6b1"}}>{countdown||"--:--"}</strong><small style={{color:"#9eb2c7"}}>{remainingMs===0?"Invoice telah kedaluwarsa":invoice.expiresAt?"Batas pembayaran "+new Date(invoice.expiresAt).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",second:"2-digit",timeZone:"Asia/Jakarta"})+" WIB":"Menunggu waktu kedaluwarsa"}</small></div><div style={{background:"#fff",padding:12,borderRadius:10,margin:"auto"}}><QRCodeSVG value={invoice.qrisPayload} size={220}/></div></>}
    {order.accessCode&&<div style={{background:"#142234",padding:12,borderRadius:8,fontSize:12}}>Kode akses Guest: <b>{order.accessCode}</b><br/>Simpan kode ini untuk memeriksa pembayaran.</div>}
    <div style={{background:"#142234",padding:12,borderRadius:8,textAlign:"left"}}><b>Daftar slot tim</b>{order.registrations?.map(x=><p key={x.registration_code} style={{margin:"7px 0",fontSize:12}}>{x.slot_number}. {x.registration_code}</p>)}</div>
    {paid?<><div role="status" style={{display:"grid",justifyItems:"center",gap:8,padding:"18px 12px",background:"rgba(40,217,157,.09)",border:"1px solid rgba(40,217,157,.28)",borderRadius:12}}><div aria-label="Pembayaran berhasil" style={{width:58,height:58,borderRadius:"50%",background:"#28d99d",color:"#062017",display:"grid",placeItems:"center",fontSize:36,fontWeight:900}}>✓</div><b style={{color:"#55e6b1",fontSize:16}}>PEMBAYARAN BERHASIL</b><p style={{margin:0,color:"#d2e2ee",fontSize:13,lineHeight:1.6}}>Pendaftaran tim kamu sudah dikonfirmasi. Untuk masuk ke grup WhatsApp {mode.mode}, silakan klik tombol di bawah ini.</p></div>{group?<a href={group} target="_blank" rel="noopener noreferrer" style={{...primary,textDecoration:"none",display:"block"}}>Gabung Grup WhatsApp {mode.mode}</a>:<p className="muted">Link grup belum tersedia. Silakan hubungi panitia.</p>}</>:<><p className="muted">Status: {paymentStatus||"Menunggu konfirmasi otomatis."}</p>{message&&<p className="form-note" role="status">{message}</p>}<button type="button" style={{...outline,width:"100%",opacity:checking ? 0.65 : 1}} disabled={checking} onClick={()=>check(true)}>{checking?"Memeriksa pembayaran...":"Sudah bayar · Periksa status"}</button></>}
   </div>}
  </div></div>}
 </div></section>;
}
