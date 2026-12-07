import React, { useEffect, useMemo, useState } from "react";

const money = value => "Rp" + Number(value || 0).toLocaleString("id-ID");
const field = {width:"100%",boxSizing:"border-box",padding:"11px 12px",border:"1px solid #30445b",borderRadius:8,background:"#0a1420",color:"#edf4fb",font:"500 12px Inter,Arial,sans-serif"};
const labelStyle = {display:"grid",gap:7,color:"#b8c7d6",fontSize:10,fontWeight:800};
const panel = {border:"1px solid #293b50",borderRadius:11,background:"#0d1724",padding:16};
const btn = {padding:"10px 13px",border:"1px solid #27775d",borderRadius:7,background:"#174c3b",color:"#62efba",fontSize:10,fontWeight:900,cursor:"pointer"};
const mutedBtn = {...btn,borderColor:"#39485b",background:"#172333",color:"#c2cfdd"};

function blankForm(){return {title:"",description:"",posterUrl:"",eventDate:"",location:"",registrationFee:"",status:"draft",br:false,brSlots:"24",brLink:"",cs:false,csSlots:"16",csMulti:true,csMaxPerTeam:"3",csLink:""};}
function downloadCsv(rows, filename){
  const columns=["registration_code","team_name","captain_name","whatsapp","mode","slot_number","fee_amount","status","created_at"];
  const csv=[columns.join(","),...rows.map(r=>columns.map(k=>'"'+String(k==="team_name"?r.team_name:k==="captain_name"?r.captain_name:k==="whatsapp"?r.whatsapp:r[k]??"").replaceAll('"','""')+'"').join(","))].join("\r\n");
  const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url);
}

export default function OfflineTournamentManager({ ownerApi, role }) {
  const [events,setEvents]=useState([]),[selected,setSelected]=useState(null),[registrations,setRegistrations]=useState([]),[payments,setPayments]=useState([]);
  const [form,setForm]=useState(blankForm()),[editing,setEditing]=useState(false),[showForm,setShowForm]=useState(false);
  const [tab,setTab]=useState("BR"),[search,setSearch]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const loadEvents=async()=>{const r=await ownerApi("/api/owner/offline/events");setEvents(r.events||[]);};
  const loadDetail=async event=>{setSelected(event);const [r,p]=await Promise.all([ownerApi("/api/owner/offline/registrations?eventId="+event.id),ownerApi("/api/owner/offline/payments?eventId="+event.id)]);setRegistrations(r.registrations||[]);setPayments(p.payments||[]);};
  useEffect(()=>{loadEvents().catch(e=>setMessage(e.message));},[]);
  const startCreate=()=>{setSelected(null);setForm(blankForm());setEditing(false);setShowForm(true);setMessage("");};
  const startEdit=event=>{const br=event.modes?.find(m=>m.mode==="BR"),cs=event.modes?.find(m=>m.mode==="CS");setSelected(event);setForm({title:event.title,description:event.description||"",posterUrl:event.poster_url||"",eventDate:event.event_date||"",location:event.location||"",registrationFee:String(event.registration_fee),status:event.status,br:!!br,brSlots:String(br?.max_slots||24),brLink:br?.whatsapp_group_url||"",cs:!!cs,csSlots:String(cs?.max_slots||16),csMulti:!!cs?.allow_multi_slot,csMaxPerTeam:String(cs?.max_slots_per_team||1),csLink:cs?.whatsapp_group_url||""});setEditing(true);setShowForm(true);setMessage("");};
  const save=async e=>{e.preventDefault();setBusy(true);setMessage("");try{
    const modes=[];if(form.br)modes.push({mode:"BR",maxSlots:Number(form.brSlots),allowMultiSlot:false,maxSlotsPerTeam:1,whatsappGroupUrl:form.brLink});
    if(form.cs)modes.push({mode:"CS",maxSlots:Number(form.csSlots),allowMultiSlot:form.csMulti,maxSlotsPerTeam:form.csMulti?Number(form.csMaxPerTeam):1,whatsappGroupUrl:form.csLink});
    if(!modes.length)throw new Error("Pilih minimal satu mode pertandingan.");
    const body={title:form.title,description:form.description,posterUrl:form.posterUrl,eventDate:form.eventDate,location:form.location,registrationFee:Number(form.registrationFee),status:form.status,modes};
    if(editing)await ownerApi("/api/owner/offline/events",{method:"PATCH",body:JSON.stringify({...body,id:selected.id})});
    else await ownerApi("/api/owner/offline/events",{method:"POST",body:JSON.stringify(body)});
    await loadEvents();setShowForm(false);setMessage(editing?"Turnamen berhasil diperbarui.":"Turnamen berhasil dibuat.");
  }catch(e){setMessage(e.message);}finally{setBusy(false);}};
  const changeStatus=async(event,status)=>{setBusy(true);setMessage("");try{await ownerApi("/api/owner/offline/events",{method:"PATCH",body:JSON.stringify({id:event.id,status})});await loadEvents();if(selected?.id===event.id){const fresh=(await ownerApi("/api/owner/offline/events")).events.find(x=>x.id===event.id);if(fresh)await loadDetail(fresh);}setMessage("Status turnamen diperbarui.");}catch(e){setMessage(e.message);}finally{setBusy(false);}};
  const filtered=useMemo(()=>registrations.filter(r=>r.mode===tab&&(String(r.team_name||"")+" "+String(r.captain_name||"")+" "+String(r.registration_code||"")).toLowerCase().includes(search.toLowerCase())),[registrations,tab,search]);
  const stats=selected?.modes||[];
  const css={display:"grid",gap:14};
  return <div className="owner-panel owner-module-placeholder">
    <div className="owner-panel-heading"><div><h3>Manajemen Tour Offline</h3><p>Kelola event, kuota mode, peserta, dan pembayaran terpisah dari FT 5K.</p></div><span className="owner-data-tag">OFFLINE DATABASE</span></div>
    <div style={{padding:16,display:"grid",gap:16}}>
      {message&&<p className="form-note" role="status">{message}</p>}
      {!showForm&&!selected&&<><div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><div><b style={{color:"#e7eff8"}}>{events.length} turnamen</b><p style={{color:"#8296aa",fontSize:10,margin:"5px 0 0"}}>Buat dan kelola event offline dari satu tempat.</p></div><button style={btn} onClick={startCreate}>＋ TAMBAH TURNAMEN</button></div>
        {events.length===0&&<div className="admin-empty">Belum ada turnamen offline. Buat turnamen pertama untuk memulai.</div>}
        <div style={css}>{events.map(event=><article key={event.id} style={{...panel,display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:14,alignItems:"center"}}>
          <div style={{display:"flex",gap:13,alignItems:"center",minWidth:0}}>{event.poster_url?<img src={event.poster_url} alt="" style={{width:76,height:88,objectFit:"cover",borderRadius:7,border:"1px solid #30445b"}}/>:<div style={{width:76,height:88,display:"grid",placeItems:"center",borderRadius:7,background:"#172638",color:"#51dfac",fontSize:24}}>⚑</div>}
            <div style={{minWidth:0}}><b style={{color:"#edf3f8",fontSize:13}}>{event.title}</b><p style={{margin:"5px 0",fontSize:10,color:"#8799ae"}}>{event.event_date||"Tanggal belum diatur"} · {event.location||"Lokasi belum diatur"}</p><p style={{margin:"5px 0",fontSize:10,color:"#b9c8d6"}}>{money(event.registration_fee)} / slot · {(event.modes||[]).map(m=>m.mode+" "+m.registered_slots+"/"+m.max_slots).join(" · ")}</p><span className="admin-status active">{String(event.status||"draft").toUpperCase()}</span></div></div>
          <div style={{display:"flex",gap:7,flexWrap:"wrap",justifyContent:"flex-end"}}><button style={mutedBtn} onClick={()=>loadDetail(event).catch(e=>setMessage(e.message))}>Data & Pembayaran</button><button style={mutedBtn} onClick={()=>startEdit(event)}>Edit</button></div>
        </article>)}</div></>}
      {showForm&&<form onSubmit={save} style={{...panel,display:"grid",gap:14}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><b style={{color:"#eaf2fa"}}>{editing?"Edit Turnamen":"Tambah Turnamen Offline"}</b><button type="button" style={mutedBtn} onClick={()=>setShowForm(false)}>Tutup</button></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12}}>
          <label style={labelStyle}>Nama turnamen<input style={field} value={form.title} maxLength={120} onChange={e=>setForm(v=>({...v,title:e.target.value}))} required placeholder="Nama event"/></label>
          <label style={labelStyle}>Tanggal<input style={field} type="date" value={form.eventDate} onChange={e=>setForm(v=>({...v,eventDate:e.target.value}))} required/></label>
          <label style={labelStyle}>Harga per slot (Rp)<input style={field} type="number" min="1" value={form.registrationFee} onChange={e=>setForm(v=>({...v,registrationFee:e.target.value}))} required placeholder="100000"/></label>
          <label style={labelStyle}>Lokasi<input style={field} value={form.location} onChange={e=>setForm(v=>({...v,location:e.target.value}))} placeholder="Lokasi turnamen"/></label>
          <label style={labelStyle}>URL poster<input style={field} type="url" value={form.posterUrl} onChange={e=>setForm(v=>({...v,posterUrl:e.target.value}))} placeholder="https://..."/></label>
          <label style={labelStyle}>Status pendaftaran<select style={field} value={form.status} onChange={e=>setForm(v=>({...v,status:e.target.value}))}><option value="draft">Draft</option><option value="open">Buka pendaftaran</option><option value="closed">Tutup pendaftaran</option></select></label>
        </div>
        <label style={labelStyle}>Deskripsi<textarea style={{...field,minHeight:85,resize:"vertical"}} value={form.description} onChange={e=>setForm(v=>({...v,description:e.target.value}))} placeholder="Informasi dan peraturan turnamen"/></label>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(250px,1fr))",gap:12}}>
          <section style={{...panel,display:"grid",gap:10}}><label style={{display:"flex",gap:9,alignItems:"center",color:"#e7eff8",fontSize:12,fontWeight:900}}><input type="checkbox" checked={form.br} onChange={e=>setForm(v=>({...v,br:e.target.checked}))}/> Battle Royale</label>{form.br&&<><label style={labelStyle}>Kuota tim BR<input style={field} type="number" min="1" value={form.brSlots} onChange={e=>setForm(v=>({...v,brSlots:e.target.value}))}/></label><label style={labelStyle}>Link grup WhatsApp BR<input style={field} type="url" value={form.brLink} onChange={e=>setForm(v=>({...v,brLink:e.target.value}))} placeholder="https://chat.whatsapp.com/..."/></label><small style={{color:"#8296aa"}}>BR: satu tim hanya boleh mendaftar satu kali.</small></>}</section>
          <section style={{...panel,display:"grid",gap:10}}><label style={{display:"flex",gap:9,alignItems:"center",color:"#e7eff8",fontSize:12,fontWeight:900}}><input type="checkbox" checked={form.cs} onChange={e=>setForm(v=>({...v,cs:e.target.checked}))}/> Clash Squad</label>{form.cs&&<><label style={labelStyle}>Kuota slot CS<input style={field} type="number" min="1" value={form.csSlots} onChange={e=>setForm(v=>({...v,csSlots:e.target.value}))}/></label><label style={{display:"flex",gap:9,alignItems:"center",color:"#c5d3df",fontSize:10}}><input type="checkbox" checked={form.csMulti} onChange={e=>setForm(v=>({...v,csMulti:e.target.checked}))}/> Izinkan multi-slot</label>{form.csMulti&&<label style={labelStyle}>Maksimal slot per tim<input style={field} type="number" min="2" max={form.csSlots} value={form.csMaxPerTeam} onChange={e=>setForm(v=>({...v,csMaxPerTeam:e.target.value}))}/></label>}<label style={labelStyle}>Link grup WhatsApp CS<input style={field} type="url" value={form.csLink} onChange={e=>setForm(v=>({...v,csLink:e.target.value}))} placeholder="https://chat.whatsapp.com/..."/></label><small style={{color:"#8296aa"}}>Satu invoice dapat mencakup beberapa slot CS.</small></>}</section>
        </div>
        <div style={{display:"flex",gap:9,flexWrap:"wrap"}}><button style={btn} disabled={busy}>{busy?"MENYIMPAN...":editing?"SIMPAN PERUBAHAN":"BUAT TURNAMEN"}</button><button type="button" style={mutedBtn} onClick={()=>setShowForm(false)}>Batal</button></div>
      </form>}
      {selected&&!showForm&&<div style={{display:"grid",gap:13}}>
        <div style={{display:"flex",gap:10,alignItems:"center",justifyContent:"space-between",flexWrap:"wrap"}}><div><button style={mutedBtn} onClick={()=>setSelected(null)}>← Daftar Turnamen</button><h3 style={{color:"#edf3f8",margin:"12px 0 4px"}}>{selected.title}</h3><small style={{color:"#8296aa"}}>{selected.event_date} · {selected.location||"Lokasi belum diatur"}</small></div><div style={{display:"flex",gap:7,flexWrap:"wrap"}}><button style={mutedBtn} onClick={()=>startEdit(selected)}>Edit event</button><button style={mutedBtn} onClick={()=>loadDetail(selected).catch(e=>setMessage(e.message))}>Muat ulang</button></div></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:10}}>{stats.map(m=><div key={m.id} style={panel}><b style={{color:"#edf3f8"}}>{m.mode==="BR"?"Battle Royale":"Clash Squad"}</b><div style={{fontSize:25,fontWeight:900,color:"#5be8b5",margin:"8px 0"}}>{m.registered_slots||0}/{m.max_slots}</div><small style={{color:"#8fa2b6"}}>{Math.max(0,m.max_slots-(m.registered_slots||0))} slot tersedia</small></div>)}</div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{stats.map(m=><button key={m.id} style={tab===m.mode?btn:mutedBtn} onClick={()=>setTab(m.mode)}>{m.mode==="BR"?"Battle Royale":"Clash Squad"}</button>)}<button style={mutedBtn} onClick={()=>setTab("PAYMENTS")}>Pembayaran ({payments.length})</button></div>
        {tab==="PAYMENTS"?<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:650,fontSize:11}}><thead><tr>{["INVOICE","MODE","SLOT","NOMINAL","STATUS","DIBAYAR"].map(x=><th key={x} style={{textAlign:"left",padding:10,color:"#8ea1b5",borderBottom:"1px solid #293b50"}}>{x}</th>)}</tr></thead><tbody>{payments.map(p=><tr key={p.id}>{[p.invoice_code||p.provider_reference||"—",p.event_mode_id,p.slot_count,money(p.total_amount||p.amount),p.status,p.paid_at?new Date(p.paid_at).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"}):"—"].map((x,i)=><td key={i} style={{padding:10,borderBottom:"1px solid #223247",color:"#d7e1eb"}}>{x}</td>)}</tr>)}</tbody></table>{!payments.length&&<div className="admin-empty">Belum ada pembayaran.</div>}</div>:<><div style={{display:"flex",gap:9,flexWrap:"wrap",alignItems:"center",justifyContent:"space-between"}}><input style={{...field,maxWidth:300}} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari tim, kapten, atau kode..."/><button style={mutedBtn} onClick={()=>downloadCsv(filtered,"swebe-offline-"+tab.toLowerCase()+".csv")}>Export Excel/CSV</button></div><div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:850,fontSize:11}}><thead><tr>{["KODE","NAMA TIM","KAPTEN","WHATSAPP","SLOT","HARGA","STATUS","PEMBAYARAN"].map(x=><th key={x} style={{textAlign:"left",padding:10,color:"#8ea1b5",borderBottom:"1px solid #293b50"}}>{x}</th>)}</tr></thead><tbody>{filtered.map(r=><tr key={r.id}>{[r.registration_code,r.team_name,r.captain_name,r.whatsapp,r.slot_number,money(r.fee_amount),r.status,r.payment?.status||"—"].map((x,i)=><td key={i} style={{padding:10,borderBottom:"1px solid #223247",color:"#d7e1eb",whiteSpace:"nowrap"}}>{x??"—"}</td>)}</tr>)}</tbody></table>{!filtered.length&&<div className="admin-empty">Belum ada peserta pada mode ini.</div>}</div></>}
      </div>}
      {role!=="owner"&&<p style={{color:"#8296aa",fontSize:10}}>Akses Admin mengikuti kebijakan pengelola.</p>}
    </div>
  </div>;
}
