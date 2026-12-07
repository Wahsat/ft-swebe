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
 const [selected,setSelected]=useState(null),[mode,setMode]=useState(null),[team,setTeam]=useState(""),[captain,setCaptain]=useState(""),[wa,setWa]=useState(""),[slots,setSlots]=useState(1);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[order,setOrder]=useState(null),[paid,setPaid]=useState(false),[group,setGroup]=useState(null),[paymentStatus,setPaymentStatus]=useState("");
 const load=async()=>{const r=await fetch("/api/public/offline/events",{cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Gagal memuat turnamen.");setEvents(d.events||[]);};
 useEffect(()=>{load().catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
 const check=async()=>{if(!order)return;try{const q=new URLSearchParams({orderId:order.id});if(order.accessCode)q.set("guestCode",order.accessCode);const auth=await supabase.auth.getSession();const r=await fetch("/api/public/offline/payment-status?"+q,{headers:auth.data.session?{authorization:"Bearer "+auth.data.session.access_token}:{},cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Status pembayaran belum tersedia.");setPaymentStatus(d.status);if(d.paid){setPaid(true);setGroup(d.whatsappGroupUrl||null);setOrder(v=>({...v,registrations:d.registrations||v.registrations}));}}catch(e){setMessage(e.message);}};
 useEffect(()=>{if(!order||paid)return;const timer=setInterval(check,4000);return()=>clearInterval(timer);},[order?.id,paid]);
 const begin=(event,m)=>{setSelected(event);setMode(m);setSlots(1);setMessage("");setOrder(null);setPaid(false);setGroup(null);};
 const submit=async e=>{e.preventDefault();setBusy(true);setMessage("");try{const auth=await supabase.auth.getSession();const r=await fetch("/api/public/offline/register",{method:"POST",headers:{"content-type":"application/json",...(auth.data.session?{authorization:"Bearer "+auth.data.session.access_token}:{})},body:JSON.stringify({eventId:selected.id,modeId:mode.id,teamName:team,captainName:captain,whatsapp:wa,slots:Number(slots)})});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Pendaftaran gagal.");setOrder(d.order);setInvoice(d.invoice);}catch(e){setMessage(e.message);}finally{setBusy(false);}};
 const [invoice,setInvoice]=useState(null);
 const close=()=>{setSelected(null);setMode(null);setOrder(null);setInvoice(null);setPaid(false);setMessage("");};
 const dateLabel=d=>{if(!d)return "Tanggal menyusul";const raw=String(d);const parsed=/^\\d{4}-\\d{2}-\\d{2}$/.test(raw)?new Date(raw+"T12:00:00+07:00"):new Date(raw);return Number.isNaN(parsed.getTime())?"Tanggal belum valid":parsed.toLocaleDateString("id-ID",{timeZone:"Asia/Jakarta",day:"numeric",month:"long",year:"numeric"});};
 return <section className="portal-extra section" id="offline"><div className="container">
  <div className="section-heading"><div><div className="eyebrow">EVENT KOMUNITAS · KFF BOYOLALI</div><h2>INFO OFFLINE <span>BYL</span></h2><p className="muted">Pilih turnamen, mode pertandingan, lalu daftarkan tim secara online.</p></div><button style={outline} onClick={()=>load().catch(e=>setError(e.message))}>Muat ulang</button></div>
  {loading&&<p className="muted">Memuat turnamen offline...</p>}{error&&<p className="form-note">{error}</p>}
  {!loading&&!error&&!events.length&&<div style={box}>Belum ada turnamen offline yang membuka pendaftaran. Silakan cek kembali nanti.</div>}
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:15}}>
   {events.map(event=><article key={event.id} style={{...box,overflow:"hidden",padding:0}}>{event.poster_url&&<img src={event.poster_url} alt={"Poster "+event.title} style={{width:"100%",maxHeight:260,objectFit:"cover"}}/>}<div style={{padding:16}}><div className="eyebrow">PENDAFTARAN DIBUKA</div><h3 style={{margin:"8px 0",color:"#edf4fb"}}>{event.title}</h3><p className="muted" style={{fontSize:12}}>{dateLabel(event.event_date)}{event.location?" · "+event.location:""}</p>{event.description&&<p style={{fontSize:12,color:"#a9bacb",lineHeight:1.6}}>{event.description}</p>}<b style={{color:"#56e6b1"}}>{rupiah(event.registration_fee)} / slot</b>
    <div style={{display:"grid",gap:9,marginTop:14}}>{event.modes.map(m=><div key={m.id} style={{background:"#142234",borderRadius:9,padding:11,display:"grid",gap:7}}><div style={{display:"flex",justifyContent:"space-between",gap:8}}><b>{m.mode==="BR"?"Battle Royale":"Clash Squad"}</b><small>{m.registered_slots}/{m.max_slots} slot</small></div><small style={{color:"#92a7bb"}}>{m.remaining_slots} slot tersisa{m.mode==="CS"&&m.allow_multi_slot?" · Multi-slot maks. "+m.max_slots_per_team:""}</small><button style={primary} disabled={!m.remaining_slots} onClick={()=>begin(event,m)}>{m.remaining_slots?"Daftar "+m.mode:"Slot Penuh"}</button></div>)}</div>
   </div></article>)}
  </div>
  {selected&&<div role="dialog" aria-modal="true" style={{position:"fixed",inset:0,zIndex:2000,background:"rgba(2,8,15,.82)",display:"grid",placeItems:"center",padding:14,overflowY:"auto"}}><div style={{...box,width:"min(520px,100%)",maxHeight:"92vh",overflowY:"auto"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center"}}><div><small className="eyebrow">PENDAFTARAN TOUR OFFLINE</small><h3 style={{margin:"6px 0"}}>{selected.title}</h3></div><button style={outline} onClick={close}>Tutup</button></div>
   {!order?<form onSubmit={submit} style={{display:"grid",gap:12,marginTop:16}}><div style={{background:"#142234",padding:12,borderRadius:8}}><b>{mode.mode==="BR"?"Battle Royale":"Clash Squad"}</b><p style={{fontSize:12,color:"#a9bacb"}}>{rupiah(selected.registration_fee)} per slot · {mode.remaining_slots} slot tersedia</p></div>
    <label style={{display:"grid",gap:6,fontSize:12}}>Nama tim<input style={input} value={team} onChange={e=>setTeam(e.target.value)} minLength={2} maxLength={60} required/></label>
    <label style={{display:"grid",gap:6,fontSize:12}}>Nama kapten<input style={input} value={captain} onChange={e=>setCaptain(e.target.value)} minLength={2} maxLength={60} required/></label>
    <label style={{display:"grid",gap:6,fontSize:12}}>Nomor WhatsApp<input style={input} value={wa} onChange={e=>setWa(e.target.value)} minLength={9} maxLength={20} required inputMode="tel"/></label>
    {mode.mode==="CS"&&mode.allow_multi_slot&&<label style={{display:"grid",gap:6,fontSize:12}}>Jumlah slot<select style={input} value={slots} onChange={e=>setSlots(Number(e.target.value))}>{Array.from({length:Math.min(mode.max_slots_per_team,mode.remaining_slots)},(_,i)=>i+1).map(n=><option key={n} value={n}>{n} slot · {rupiah(selected.registration_fee*n)}</option>)}</select></label>}
    <p style={{fontSize:11,color:"#91a5b9"}}>Total pembayaran: <b style={{color:"#57e8b3"}}>{rupiah(selected.registration_fee*slots)}</b>. Satu pesanan menggunakan satu invoice QRIS.</p>
    {message&&<p className="form-note">{message}</p>}<button style={primary} disabled={busy}>{busy?"Memproses...":"Daftar & Buat Invoice QRIS"}</button>
   </form>:<div style={{display:"grid",gap:12,marginTop:16,textAlign:"center"}}><div className="eyebrow">{paid?"PEMBAYARAN BERHASIL":"MENUNGGU PEMBAYARAN"}</div><h3>{paid?"Pendaftaran terkonfirmasi":"Selesaikan pembayaran QRIS"}</h3><b>{invoice?.invoice}</b><p className="muted">Total: {rupiah(invoice?.totalAmount)} · {order.slots} slot</p>{!paid&&invoice?.qrisPayload&&<div style={{background:"#fff",padding:12,borderRadius:10,margin:"auto"}}><QRCodeSVG value={invoice.qrisPayload} size={220}/></div>}
    {order.accessCode&&<div style={{background:"#142234",padding:12,borderRadius:8,fontSize:12}}>Kode akses Guest: <b>{order.accessCode}</b><br/>Simpan kode ini untuk memeriksa pembayaran.</div>}
    <div style={{background:"#142234",padding:12,borderRadius:8,textAlign:"left"}}><b>Daftar slot tim</b>{order.registrations?.map(x=><p key={x.registration_code} style={{margin:"7px 0",fontSize:12}}>{x.slot_number}. {x.registration_code}</p>)}</div>
    {paid?(group?<a href={group} target="_blank" rel="noopener noreferrer" style={{...primary,textDecoration:"none"}}>Gabung Grup WhatsApp {mode.mode}</a>:<p className="muted">Pembayaran berhasil. Link grup belum tersedia; hubungi panitia.</p>):<><p className="muted">Status: {paymentStatus||"Menunggu konfirmasi otomatis."}</p><button style={outline} onClick={check}>Sudah bayar · Periksa status</button></>}
   </div>}
  </div></div>}
 </div></section>;
}
