import React,{useEffect,useState} from "react";
import {supabase} from "../lib/supabase.js";
import {QRCodeSVG} from "qrcode.react";
const card={background:"linear-gradient(145deg,#122235,#0d1724)",border:"1px solid #2b4057",borderRadius:14,padding:16,color:"#edf4fb"};
const muted={color:"#91a5ba",fontSize:12};
const field={width:"100%",boxSizing:"border-box",padding:11,border:"1px solid #30445b",borderRadius:9,background:"#09131f",color:"#edf4fb"};
const button={padding:"10px 14px",border:"1px solid #394e65",borderRadius:9,background:"#17283a",color:"#e4edf6",fontWeight:800,cursor:"pointer"};
const money=n=>"Rp"+Number(n||0).toLocaleString("id-ID");
const statusLabel=s=>({paid:"PAID",pending:"PENDING",expired:"EXPIRED",confirmed:"TERKONFIRMASI"}[String(s||"").toLowerCase()]||String(s||"—").toUpperCase());
const statusColor=s=>String(s||"").toLowerCase()==="paid"||String(s||"").toLowerCase()==="confirmed"?"#42dfa9":String(s||"").toLowerCase()==="pending"?"#f2c66d":"#f18b8b";
export default function MemberDashboard({onClose,onSignOut}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState("");
 const [editing,setEditing]=useState(false),[fullName,setFullName]=useState(""),[whatsapp,setWhatsapp]=useState(""),[saving,setSaving]=useState(false),[message,setMessage]=useState("");
 const [checkout,setCheckout]=useState(null),[checkoutBusy,setCheckoutBusy]=useState(""),[checkoutError,setCheckoutError]=useState(""),[clock,setClock]=useState(Date.now());
 const load=async()=>{setBusy(true);setError("");try{const {data:s}=await supabase.auth.getSession();if(!s.session)throw new Error("Sesi login tidak ditemukan.");const r=await fetch("/api/member/history",{headers:{authorization:"Bearer "+s.session.access_token},cache:"no-store"});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Gagal memuat akun.");setData(d);setFullName(d.profile.fullName||"");setWhatsapp(d.profile.whatsapp||"");}catch(e){setError(e.message);}finally{setBusy(false);}};
 useEffect(()=>{load();const t=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(t);},[]);
 const date=v=>v?new Date(v).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Jakarta"}):"—";
 const expiryOf=(x,offline)=>offline?x.payment?.expires_at:x.payment_expires_at;
 const canPay=(x,offline)=>String(x.payment?.status||"").toLowerCase()==="pending"&&!!expiryOf(x,offline)&&Date.parse(expiryOf(x,offline))>clock;
 const remaining=v=>{const ms=Math.max(0,Date.parse(v)-clock),m=Math.floor(ms/60000),s=Math.floor(ms%60000/1000);return m+":"+String(s).padStart(2,"0");};
 const save=async e=>{e.preventDefault();setSaving(true);setMessage("");try{const {data:s}=await supabase.auth.getSession();const r=await fetch("/api/member/profile",{method:"PATCH",headers:{"content-type":"application/json",authorization:"Bearer "+s.session.access_token},body:JSON.stringify({fullName,whatsapp})});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Gagal menyimpan profil.");setData(v=>({...v,profile:{...v.profile,...d.profile}}));setEditing(false);setMessage("Profil berhasil diperbarui.");}catch(e){setMessage(e.message);}finally{setSaving(false);}};
 const openCheckout=async(x,offline=false)=>{
  const key=offline?x.order_id:x.id;if(!key)return;
  setCheckoutBusy(key);setCheckoutError("");try{const {data:s}=await supabase.auth.getSession();if(!s.session)throw new Error("Sesi login tidak ditemukan.");
   const r=await fetch("/api/member/payment-checkout",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+s.session.access_token},body:JSON.stringify(offline?{orderId:x.order_id}:{registrationId:x.id})});
   const p=await r.json();if(!r.ok||!p.ok)throw new Error(p.error||"Gagal memuat pembayaran.");setCheckout({...p,registration:x});
  }catch(e){setCheckoutError(e.message);}finally{setCheckoutBusy("");}
 };
 const historyCard=(x,offline=false)=><article key={x.id} style={{...card,marginBottom:10}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"start",flexWrap:"wrap"}}><b>{offline?(x.event?.title||"Turnamen Offline"):(x.session?.session_name||"Scrim Online")}</b><span style={{fontSize:10,fontWeight:900,color:statusColor(x.payment?.status)}}>{statusLabel(x.payment?.status||x.status)}</span></div>
   <p style={muted}>{offline?(x.mode||"—")+" · "+(x.team_name||"—")+" · "+(x.captain_name||"—"):(x.session?.operational_date||"")+" · "+x.registration_code}</p>
   {offline&&<p style={muted}>{x.team_name||"—"} · {x.registration_code}</p>}
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(115px,1fr))",gap:8,marginTop:10}}>
    <div><small style={muted}>KODE PENDAFTARAN</small><div style={{fontSize:12,fontWeight:800,overflowWrap:"anywhere"}}>{x.registration_code||"—"}</div></div>
    <div><small style={muted}>NOMINAL</small><div style={{fontSize:12,fontWeight:800}}>{money(offline?x.payment?.total_amount:x.payment?.amount)}</div></div>
    <div><small style={muted}>STATUS PEMBAYARAN</small><div style={{fontSize:12,fontWeight:900,color:statusColor(x.payment?.status)}}>{statusLabel(x.payment?.status||"belum ada data")}</div></div>
    <div><small style={muted}>STATUS PENDAFTARAN</small><div style={{fontSize:12,fontWeight:800}}>{statusLabel(x.status)}</div></div>
   </div>
   <p style={{...muted,marginBottom:0}}>Tanggal: {date(x.created_at)}{x.payment?.paid_at?" · Dibayar: "+date(x.payment.paid_at):""}</p>
   {canPay(x,offline)&&<div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginTop:12}}><span style={{fontSize:11,color:"#f2c66d"}}>Batas pembayaran · {remaining(expiryOf(x,offline))}</span><button style={{...button,borderColor:"#287c5d",background:"#123c30",color:"#67edbd"}} disabled={checkoutBusy===(offline?x.order_id:x.id)} onClick={()=>openCheckout(x,offline)}>{checkoutBusy===(offline?x.order_id:x.id)?"Memuat QRIS...":"Bayar Sekarang"}</button></div>}
   {String(x.payment?.status||"").toLowerCase()==="pending"&&!canPay(x,offline)&&<p style={{...muted,marginTop:10}}>Waktu pembayaran telah berakhir. Hubungi Admin untuk pemeriksaan.</p>}
   {String(x.payment?.status||"").toLowerCase()==="paid"&&x.whatsappGroupUrl&&<a href={x.whatsappGroupUrl} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:8,marginTop:13,padding:"10px 14px",borderRadius:9,background:"#126b4c",border:"1px solid #26966d",color:"#eafff5",fontSize:12,fontWeight:900,textDecoration:"none"}}>Gabung Grup WhatsApp ↗</a>}
   {String(x.payment?.status||"").toLowerCase()==="paid"&&!x.whatsappGroupUrl&&<p style={{...muted,marginTop:12,marginBottom:0}}>Link grup WhatsApp belum tersedia. Silakan hubungi admin.</p>}
  </article>;
 return <div className="modal-backdrop" onClick={onClose} style={{backdropFilter:"blur(8px)",padding:12}}><section className="modal" onClick={e=>e.stopPropagation()} style={{width:"min(820px,100%)",maxHeight:"92vh",overflowY:"auto",border:"1px solid #30465e",borderRadius:18,background:"#0a1420",boxShadow:"0 24px 90px #000a",padding:22}}>
  <button className="modal-close" aria-label="Tutup dashboard" onClick={onClose}>×</button>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",paddingRight:28}}><div><div style={{fontSize:10,fontWeight:900,letterSpacing:2,color:"#42dfa9"}}>SWEBE MEMBER AREA</div><h2 style={{margin:"7px 0 4px",fontSize:28}}>Akun <span>SWEBE.</span></h2><p style={{...muted,margin:0}}>Kelola profil dan pantau aktivitas turnamenmu.</p></div><div style={{fontSize:10,fontWeight:900,color:"#42dfa9",border:"1px solid #23694f",background:"#103326",borderRadius:20,padding:"7px 11px"}}>● MEMBER AKTIF</div></div>
  {busy?<p style={muted}>Memuat dashboard...</p>:error?<p className="form-note" role="alert">{error}</p>:data&&<>
   <section style={{...card,marginTop:18,background:"linear-gradient(120deg,#14352f,#122235 65%,#101c29)"}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"start",flexWrap:"wrap"}}><div><div style={{fontSize:10,color:"#42dfa9",fontWeight:900,letterSpacing:1.5}}>PROFIL MEMBER</div><h3 style={{fontSize:20,margin:"8px 0 5px"}}>{data.profile.fullName||"Member FT SWEBE"}</h3><p style={{...muted,margin:"3px 0"}}>{data.profile.email}</p><p style={{...muted,margin:"3px 0"}}>WhatsApp: {data.profile.whatsapp||"Belum diisi"}</p><p style={{fontSize:11,color:"#42dfa9",margin:"8px 0 0"}}>✓ Email terverifikasi · Bergabung {date(data.profile.createdAt)}</p></div><button style={button} onClick={()=>{setEditing(v=>!v);setMessage("");}}> {editing?"Batal":"Edit profil"}</button></div>
    {editing&&<form onSubmit={save} style={{display:"grid",gap:10,marginTop:16,borderTop:"1px solid #2b4057",paddingTop:14}}><label style={{fontSize:11,color:"#9fb2c6"}}>Nama lengkap<input style={field} value={fullName} onChange={e=>setFullName(e.target.value)} minLength={2} maxLength={80} required/></label><label style={{fontSize:11,color:"#9fb2c6"}}>Nomor WhatsApp<input style={field} value={whatsapp} onChange={e=>setWhatsapp(e.target.value)} maxLength={20} placeholder="08xxxxxxxxxx"/></label><button className="btn btn-primary" disabled={saving}>{saving?"Menyimpan...":"Simpan perubahan"}</button></form>}
   </section>
   {message&&<p className="form-note" role="status">{message}</p>}
   <section style={{marginTop:22}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}><div><div style={{fontSize:10,color:"#42dfa9",fontWeight:900,letterSpacing:1.4}}>AKTIVITAS SCRIM</div><h3 style={{margin:"5px 0 10px"}}>Riwayat Scrim Online</h3></div><span style={muted}>{data.scrimOnline?.length||0} pendaftaran</span></div>{!data.scrimOnline?.length?<p style={muted}>Belum ada riwayat Scrim Online.</p>:data.scrimOnline.map(x=>historyCard(x,false))}</section>
   <section style={{marginTop:22}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}><div><div style={{fontSize:10,color:"#42dfa9",fontWeight:900,letterSpacing:1.4}}>AKTIVITAS OFFLINE</div><h3 style={{margin:"5px 0 10px"}}>Riwayat Tour Offline</h3></div><span style={muted}>{data.offline?.length||0} pendaftaran</span></div>{!data.offline?.length?<p style={muted}>Belum ada riwayat Tour Offline.</p>:data.offline.map(x=>historyCard(x,true))}</section>
  </>}
  {checkout&&<div role="dialog" aria-modal="true" onClick={()=>setCheckout(null)} style={{position:"fixed",inset:0,zIndex:4000,background:"#020812dd",display:"grid",placeItems:"center",padding:14}}><section onClick={e=>e.stopPropagation()} style={{...card,width:"min(440px,100%)",maxHeight:"90vh",overflowY:"auto",textAlign:"center"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><b>PEMBAYARAN SWEBE PAY</b><button style={button} onClick={()=>setCheckout(null)}>Tutup</button></div><h3>{checkout.invoice.invoice||"Invoice QRIS"}</h3><p style={muted}>Nominal dasar {money(checkout.invoice.amount)} · Kode unik {money(checkout.invoice.uniqueCode||0)}</p><h2 style={{color:"#42dfa9"}}>{money(checkout.invoice.totalAmount||checkout.invoice.amount)}</h2><div style={{display:"inline-block",background:"#fff",padding:12,borderRadius:12,margin:"8px auto"}}><QRCodeSVG value={checkout.invoice.qrisPayload} size={220} level="L"/></div><p style={muted}>Batas pembayaran: {new Date(checkout.invoice.expiresAt).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Jakarta"})} WIB</p><p style={muted}>Setelah membayar, SWEBE Bridge akan memperbarui status transaksi. Tekan tombol di bawah untuk memuat status terbaru.</p><button style={{...button,width:"100%",marginTop:8}} onClick={async()=>{setCheckout(null);await load();}}>Perbarui Status Pembayaran</button></section></div>}
  {checkoutError&&<p className="form-note" role="alert">{checkoutError}</p>}
  <div style={{display:"flex",gap:10,justifyContent:"space-between",flexWrap:"wrap",marginTop:22,borderTop:"1px solid #26394d",paddingTop:16}}><button style={button} onClick={onClose}>Tutup</button><button className="btn btn-primary" onClick={onSignOut}>Keluar akun</button></div>
 </section></div>;
}
