import React,{useEffect,useMemo,useState} from "react";

const panel={border:"1px solid #293b50",borderRadius:11,background:"#0d1724",padding:16};
const field={width:"100%",boxSizing:"border-box",padding:"10px 12px",border:"1px solid #30445b",borderRadius:8,background:"#0a1420",color:"#edf4fb"};
const btn={padding:"9px 12px",border:"1px solid #27775d",borderRadius:7,background:"#174c3b",color:"#62efba",fontSize:11,fontWeight:900,cursor:"pointer"};
const muted={...btn,borderColor:"#39485b",background:"#172333",color:"#c2cfdd"};
export default function MemberManager({ownerApi}){
 const [members,setMembers]=useState([]),[search,setSearch]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const load=async()=>{const r=await ownerApi("/api/owner/members");setMembers(r.members||[]);};
 useEffect(()=>{setBusy(true);load().catch(e=>setMessage(e.message)).finally(()=>setBusy(false));},[]);
 const filtered=useMemo(()=>members.filter(m=>(m.email+" "+(m.fullName||"")+" "+m.whatsapp).toLowerCase().includes(search.toLowerCase())),[members,search]);
 const act=async(id,isActive)=>{if(!window.confirm(isActive?"Aktifkan kembali akun Member ini?":"Nonaktifkan akun Member ini? Member tidak dapat login sampai diaktifkan kembali."))return;setBusy(true);setMessage("");try{await ownerApi("/api/owner/members",{method:"PATCH",body:JSON.stringify({userId:id,isActive})});await load();setMessage("Status akun berhasil diperbarui.");}catch(e){setMessage(e.message);}finally{setBusy(false);}};
 const reset=async(email)=>{setBusy(true);setMessage("");try{const r=await ownerApi("/api/owner/members",{method:"POST",body:JSON.stringify({action:"reset-password",email})});setMessage(r.message||"Tautan reset password dibuat.");}catch(e){setMessage(e.message);}finally{setBusy(false);}};
 return <section className="owner-panel owner-module-placeholder">
  <div className="owner-panel-heading"><div><h3>Manajemen Akun Member</h3><p>Lihat data akun, status verifikasi email, aktivitas masuk, dan bantu pemulihan akun.</p></div><span className="owner-data-tag">AUTH DATABASE</span></div>
  <div style={{padding:16,display:"grid",gap:14}}>
   {message&&<p className="form-note" role="status">{message}</p>}
   <div style={{display:"flex",gap:10,justifyContent:"space-between",alignItems:"center",flexWrap:"wrap"}}><b style={{color:"#eaf2fa"}}>{members.length} akun Member</b><button style={muted} disabled={busy} onClick={()=>{setBusy(true);load().catch(e=>setMessage(e.message)).finally(()=>setBusy(false));}}>Muat ulang</button></div>
   <input style={field} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama, email, atau WhatsApp..."/>
   {busy&&<p style={{color:"#9aadc0"}}>Memuat data akun...</p>}
   <div style={{display:"grid",gap:10}}>{filtered.map(m=><article key={m.id} style={panel}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"start"}}>
     <div style={{minWidth:220,flex:1}}><b style={{color:"#edf4fb"}}>{m.fullName||"Member"}</b><p style={{margin:"5px 0",color:"#aabacc",fontSize:12}}>{m.email}</p><p style={{margin:"4px 0",color:"#8296aa",fontSize:11}}>WA: {m.whatsapp||"—"} · Daftar: {m.createdAt?new Date(m.createdAt).toLocaleDateString("id-ID"):"—"}</p><p style={{margin:"4px 0",fontSize:11,color:m.emailConfirmed?"#55e5b0":"#f3c46d"}}>{m.emailConfirmed?"Email terverifikasi":"Email belum diverifikasi"} · {m.lastSignIn?("Login terakhir "+new Date(m.lastSignIn).toLocaleString("id-ID")):"Belum pernah login"}</p><small style={{color:m.isActive?"#55e5b0":"#f3a5a5"}}>{m.isActive?"AKUN AKTIF":"AKUN NONAKTIF"}</small></div>
     <div style={{display:"flex",gap:7,flexWrap:"wrap"}}><button style={muted} disabled={busy} onClick={()=>reset(m.email)}>Kirim reset password</button><button style={m.isActive?{...muted,color:"#ffb0b0"}:btn} disabled={busy} onClick={()=>act(m.id,!m.isActive)}>{m.isActive?"Nonaktifkan":"Aktifkan"}</button></div>
    </div>
   </article>)}</div>
   {!busy&&!filtered.length&&<div className="admin-empty">Tidak ada akun Member yang cocok.</div>}
   <p style={{fontSize:11,color:"#8296aa",lineHeight:1.6}}>Demi keamanan, password asli tidak dapat dilihat oleh Owner maupun Admin. Gunakan tombol reset untuk membantu Member membuat password baru. Akun dinonaktifkan tanpa menghapus riwayat transaksi.</p>
  </div>
 </section>;
}
