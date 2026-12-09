import React, { useState } from "react";

const panel={background:"#101b27",border:"1px solid #293b50",borderRadius:14,padding:16,color:"#edf4fb",marginBottom:12};
const muted={color:"#9aabbd",fontSize:13};
const money=n=>"Rp"+Number(n||0).toLocaleString("id-ID");
export default function GuestDashboard({onClose,onAuthenticated}){
 const [code,setCode]=useState(""),[data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const login=async e=>{e.preventDefault();setBusy(true);setError("");try{const r=await fetch("/api/guest/history",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({accessCode:code.trim()})});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"Gagal masuk ke Dashboard Guest.");setData(d);onAuthenticated?.(code.trim().toUpperCase());}catch(e){setError(e.message);}finally{setBusy(false);}};
 const status=s=>String(s||"pending").toUpperCase();
 return <div className="modal-backdrop" onClick={onClose}><section className="modal" style={{width:"min(760px,calc(100vw - 24px))",maxHeight:"88vh",overflowY:"auto"}} onClick={e=>e.stopPropagation()}>
  <button className="modal-close" onClick={onClose}>×</button>
  <div className="eyebrow">GUEST ACCOUNT</div><h2>Dashboard Guest</h2>
  {!data?<><p className="muted">Masukkan kode akses Guest yang diberikan saat pendaftaran. Kode ini membuka riwayat Scrim Online dan Tour Offline yang terhubung dengannya.</p><form onSubmit={login}><label>Kode Akses Guest<input value={code} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g,""))} minLength={18} maxLength={24} required placeholder="Masukkan kode akses" autoComplete="off"/></label>{error&&<p className="form-note" role="alert">{error}</p>}<button className="btn btn-primary btn-wide" disabled={busy}>{busy?"Memeriksa...":"Masuk ke Dashboard"}</button></form></>:<>
   <div style={panel}><b>Riwayat Scrim Online</b><p style={muted}>{data.scrimOnline?.length||0} pendaftaran</p></div>
   {(data.scrimOnline||[]).map(x=><div key={x.id} style={panel}><b>{x.team?.team_name||"Tim"}</b><div style={muted}>{x.team?.captain_name||"-"} · {x.team?.whatsapp||"-"}</div><p style={muted}>{x.session?.session_name||"Sesi Scrim"} · {x.registration_code}</p><b>Status: {status(x.payment?.status||x.status)}</b><p style={muted}>Pembayaran: {money(x.payment?.amount||5000)}</p>{x.payment?.status==="paid"&&x.whatsappGroupUrl&&<p><a href={x.whatsappGroupUrl} target="_blank" rel="noreferrer">Masuk Grup WhatsApp</a></p>}{x.payment?.status==="pending"&&<p style={muted}>Pembayaran masih menunggu konfirmasi. Gunakan invoice yang diterima saat pendaftaran.</p>}</div>)}
   <div style={panel}><b>Riwayat Tour Offline</b><p style={muted}>{data.offline?.length||0} slot terdaftar</p></div>
   {(data.offline||[]).map(x=><div key={x.id} style={panel}><b>{x.team_name}</b><div style={muted}>{x.captain_name} · {x.event?.title||"Turnamen Offline"} · Mode {x.mode||"-"}</div><p style={muted}>{x.registration_code} · Slot {x.slot_number||1}/{x.slotCount||1}</p><b>Status: {status(x.payment?.status||x.status)}</b><p style={muted}>Pembayaran: {money(x.payment?.total_amount||x.payment?.amount)}</p>{x.payment?.status==="paid"&&x.whatsappGroupUrl&&<p><a href={x.whatsappGroupUrl} target="_blank" rel="noreferrer">Masuk Grup WhatsApp</a></p>}{x.payment?.status==="pending"&&<p style={muted}>Pembayaran masih menunggu konfirmasi. Selesaikan melalui invoice saat pendaftaran.</p>}</div>)}
   <button className="btn btn-outline btn-wide" onClick={()=>setData(null)}>Keluar dari Dashboard Guest</button>
  </>}
 </section></div>;
}
