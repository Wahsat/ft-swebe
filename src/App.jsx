import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { subscribeToSwebeUpdates } from "./lib/realtime.js";
import { QRCodeSVG } from "qrcode.react";
import OfflineTournamentManager from "./components/OfflineTournamentManager.jsx";
import OfflinePublicEvents from "./components/OfflinePublicEvents.jsx";
import MemberDashboard from "./components/MemberDashboard.jsx";
import GuestDashboard from "./components/GuestDashboard.jsx";
import MemberManagement from "./components/MemberManagement.jsx";
const KFF_LOGO_DATA = "data:image/webp;base64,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";


function SessionCard({ session, onRegister }) {
  const teams = Number(session.reserved_teams || 0);
  const maxTeams = Number(session.max_teams || 12);
  const status = session.display_status || "CLOSED";
  const full = status === "FULL SLOT" || teams >= maxTeams;
  const time = new Intl.DateTimeFormat("id-ID",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jakarta"}).format(new Date(session.starts_at));
  const period = Number(time.slice(0,2)) < 6 || Number(time.slice(0,2)) >= 19 ? "MALAM" : "SIANG";
  const statusClass = full ? "full" : status === "OPEN" ? "open" : "closed";
  const dateLabel = new Intl.DateTimeFormat("id-ID",{weekday:"long",day:"numeric",month:"numeric",year:"numeric",timeZone:"Asia/Jakarta"}).format(new Date(session.operational_date+"T12:00:00+07:00"));
  return <article className="session-card">
    <div className="session-top"><span className="session-period">{period}</span><span className={"status " + statusClass}>{status}</span></div>
    <div className="session-date">{dateLabel}</div>
    <div className="session-time">{time}</div>
    <div className="capacity"><div className="capacity-label"><span>Slot terisi</span><b>{teams}/{maxTeams}</b></div><div className="track"><span style={{ width: (teams / maxTeams * 100) + "%" }} /></div></div>
    <button className="btn btn-small btn-primary" disabled={!(!full && status === "OPEN")} onClick={() => onRegister(session)}>{full ? "Slot Penuh" : status === "OPEN" ? "Daftar Tim" : "Belum Dibuka"}</button>
  </article>;
}

function RegistrationModal({ session, onClose, guestAccessCode }) {
  const [teamName,setTeamName]=useState("");
  const [captainName,setCaptainName]=useState("");
  const [whatsapp,setWhatsapp]=useState("");
  const [paymentMethod,setPaymentMethod]=useState("qris_all_payment");
  const [busy,setBusy]=useState(false);
  const [checking,setChecking]=useState(false);
  const [message,setMessage]=useState("");
  const [result,setResult]=useState(null);
  const date=new Intl.DateTimeFormat("id-ID",{weekday:"long",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Asia/Jakarta"}).format(new Date(session.operational_date+"T12:00:00+07:00"));
  const time=new Date(session.starts_at).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jakarta"});
  const checkPayment=async()=>{
    if(!result?.invoice?.id||result.paid||checking)return;
    setChecking(true);setMessage("");
    try{
      const params=new URLSearchParams({registrationId:result.id});
      if(result.guestAccessCode)params.set("guestCode",result.guestAccessCode);
      const response=await fetch("/api/public/payment-status?"+params.toString(),{headers:result.accessToken?{authorization:"Bearer "+result.accessToken}:{},cache:"no-store"});
      const payload=await response.json();
      if(!response.ok||!payload.ok)throw new Error(payload.error||"Belum dapat memeriksa status pembayaran.");
      if(payload.paid)setResult(current=>({...current,paid:true,whatsappGroupUrl:payload.whatsappGroupUrl||null}));
      else setMessage("Pembayaran belum terkonfirmasi. Sistem akan memeriksa kembali secara otomatis.");
    }catch(e){setMessage(e.message||"Gagal memeriksa status pembayaran.");}
    finally{setChecking(false);}
  };
  useEffect(()=>{
    if(!result?.invoice?.id||result.paid)return;
    const timer=setInterval(()=>{
      const params=new URLSearchParams({registrationId:result.id});
      if(result.guestAccessCode)params.set("guestCode",result.guestAccessCode);
      fetch("/api/public/payment-status?"+params.toString(),{headers:result.accessToken?{authorization:"Bearer "+result.accessToken}:{},cache:"no-store"})
        .then(r=>r.json()).then(p=>{if(p.ok&&p.paid)setResult(current=>({...current,paid:true,whatsappGroupUrl:p.whatsappGroupUrl||null}));})
        .catch(()=>{});
    },4000);
    return ()=>clearInterval(timer);
  },[result?.id,result?.invoice?.id,result?.paid,result?.accessToken,result?.guestAccessCode]);
  const submit=async(e)=>{
    e.preventDefault();setBusy(true);setMessage("");
    try{
      const {data}=await supabase.auth.getSession();
      const response=await fetch("/api/public/register",{method:"POST",headers:{"content-type":"application/json",...(data.session?{authorization:"Bearer "+data.session.access_token}:{})},body:JSON.stringify({sessionId:session.id,teamName,captainName,whatsapp,paymentMethod,...(guestAccessCode?{guestAccessCode}:{})})});
      const payload=await response.json();
      if(!response.ok||!payload.ok)throw new Error(payload.error||"Pendaftaran gagal.");
      setResult({...payload.registration,invoice:payload.invoice||null,paymentMessage:payload.paymentMessage||null,accessToken:data.session?.access_token||null,paid:false});
    }catch(e){setMessage(e.message||"Pendaftaran gagal.");}
    finally{setBusy(false);}
  };
  return <div className="modal-backdrop" onClick={()=>{if(!result?.invoice||result.paid)onClose();}}><section className="modal registration-modal" onClick={e=>e.stopPropagation()}>{(!result?.invoice||result.paid)&&<button className="modal-close" onClick={onClose}>×</button>}{result?<><div className="eyebrow">PENDAFTARAN TERCATAT</div><h2>{result.paid?"Pembayaran berhasil!":"Tim berhasil didaftarkan!"}</h2><p className="muted">{result.paid?"Pembayaran sudah terkonfirmasi. Simpan kode pendaftaran kamu.":"Selesaikan pembayaran, lalu tunggu sistem mengonfirmasinya secara otomatis."}</p><div className="registration-result"><span>KODE PENDAFTARAN</span><b>{result.code}</b><small>{result.teamName} · {result.member?"MEMBER":"GUEST"}</small>{result.guestAccessCode&&<><span>KODE AKSES GUEST</span><b>{result.guestAccessCode}</b><small>Simpan kode ini. Kode hanya ditampilkan sekali.</small></>}</div>{result.invoice?<div className="registration-result" style={{marginTop:16,textAlign:"center"}}><span>INVOICE SWEBE PAY</span><b>{result.invoice.invoice}</b><small>Metode: {result.invoice.paymentMethod==="dana_app"?"BAYAR DENGAN APLIKASI DANA":"QRIS ALL PAYMENT (KECUALI DANA)"}</small><small>Nominal: Rp{Number(result.invoice.amount).toLocaleString("id-ID")}</small><small>Kode unik: Rp{Number(result.invoice.uniqueCode).toLocaleString("id-ID")}</small><b>Total: Rp{Number(result.invoice.totalAmount).toLocaleString("id-ID")}</b>{result.invoice.paymentMethod==="dana_app"&&!result.paid&&<p style={{margin:"10px 0",color:"#f4c76b",fontWeight:700}}>Scan QRIS ini melalui aplikasi DANA, lalu masukkan nominal TOTAL secara manual: Rp{Number(result.invoice.totalAmount).toLocaleString("id-ID")}.</p>}{!result.paid&&<div style={{display:"flex",justifyContent:"center",padding:16,background:"#fff",borderRadius:12,margin:"12px auto",width:"fit-content"}}><QRCodeSVG value={result.invoice.qrisPayload} size={224} level="L" includeMargin /></div>}<div style={{margin:"12px 0",padding:12,borderRadius:10,background:result.paid?"rgba(39,217,155,.12)":"rgba(244,199,107,.10)",color:result.paid?"#27d99b":"#f4c76b",fontWeight:800}}>{result.paid?"✓ PEMBAYARAN BERHASIL":"◷ MENUNGGU KONFIRMASI PEMBAYARAN"}</div>{!result.paid&&<><small>Setelah membayar, tekan tombol di bawah. Halaman juga akan memeriksa otomatis setiap 4 detik.</small><button className="btn btn-primary btn-wide" style={{marginTop:12}} disabled={checking} onClick={checkPayment}>{checking?"Memeriksa...":"Sudah Bayar, Cek Status"}</button></>}{result.paid&&result.whatsappGroupUrl?<a className="btn btn-primary btn-wide" style={{display:"block",marginTop:14,textAlign:"center",textDecoration:"none"}} href={result.whatsappGroupUrl} target="_blank" rel="noopener noreferrer">Masuk Grup WhatsApp</a>:result.paid?<small>PEMBAYARAN BERHASIL. Link grup untuk sesi ini belum tersedia; hubungi Admin.</small>:null}<small>Batas pembayaran: {new Date(result.invoice.expiresAt).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"})} WIB</small></div>:<p className="form-note" role="alert">{result.paymentMessage||"Invoice QRIS belum dapat dibuat."}</p>}{message&&<p className="form-note" role="status">{message}</p>}{!schemaReady&&<p className="form-note" role="status">Pengaturan belum dapat disimpan sampai skema database siap.</p>}{(!result.invoice||result.paid)&&<button className="btn btn-outline btn-wide" style={{marginTop:12}} onClick={onClose}>{result.paid?"Tutup":"Selesai"}</button>}</>:<><div className="eyebrow">FORM PENDAFTARAN · FT 5K</div><h2>Daftarkan <span>tim kamu.</span></h2><div className="registration-session"><b>{session.session_name}</b><small>{date} · {time} WIB · Rp5.000 / tim</small><small>{session.reserved_teams||0}/{session.max_teams||12} slot terisi</small></div><form onSubmit={submit}><label>Nama Tim<input value={teamName} onChange={e=>setTeamName(e.target.value)} maxLength={60} required placeholder="Masukkan nama tim"/></label><label>Nama Kapten<input value={captainName} onChange={e=>setCaptainName(e.target.value)} maxLength={60} required placeholder="Nama kapten tim"/></label><label>Nomor WhatsApp<input value={whatsapp} onChange={e=>setWhatsapp(e.target.value)} maxLength={20} required inputMode="tel" placeholder="08xxxxxxxxxx"/></label><label>Metode Pembayaran<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="qris_all_payment">QRIS ALL PAYMENT (KECUALI DANA)</option><option value="dana_app">BAYAR DENGAN APLIKASI DANA</option></select></label><p className="registration-account-note">Status akun akan terdeteksi otomatis: Member jika login, Guest jika belum login.</p>{message&&<p className="form-note" role="alert">{message}</p>}<button className="btn btn-primary btn-wide" disabled={busy}>{busy?"Memproses...":"Kirim Pendaftaran · Rp5.000"}</button></form></>}</section></div>;
}
function Brand({brandName="SWEBE PORTAL"}) {
  return <div className="brand"><img className="brand-kff-logo" src={KFF_LOGO_DATA} alt="Logo KFF Boyolali" /><span><b>{brandName}</b><small>COMMUNITY PORTAL</small></span></div>;
}

function Header({ onLogin, onNavigate, memberAccount, onAccount, brandName, showOffline=true }) {
  return <header className="topbar"><div className="container nav">
    <a className="brand-link" href="#"><Brand brandName={brandName} /></a>
    <nav className="portal-nav"><button type="button" onClick={() => onNavigate("informasi")}>INFORMASI</button><button type="button" onClick={() => onNavigate("komunitas")}>KOMUNITAS</button>{showOffline && <button type="button" onClick={() => onNavigate("offline")}>INFO TOUR OFFLINE BOYOLALI</button>}<a href="#tentang">TENTANG</a></nav>
    <button className="btn btn-outline" onClick={memberAccount ? onAccount : onLogin}>{memberAccount ? (memberAccount.displayName || memberAccount.email || "Akun Member") : "Masuk / Daftar"}</button>
  </div></header>;
}

function LoginModal({ onClose, onAuthenticated, onGuestDashboard }) {
  const [mode, setMode] = useState("member");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showForgot, setShowForgot] = useState(false);
  const [accountMode, setAccountMode] = useState("login");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const handleResetRequest = async () => {
    if (!email) { setMessage("Masukkan email akun yang terdaftar terlebih dahulu."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    setBusy(false);
    setMessage(error ? error.message : "Jika email terdaftar, tautan reset password akan dikirim. Periksa Inbox atau Spam.");
  };
  const handleRegister = async (e) => {
    e.preventDefault();
    setBusy(true); setMessage("");
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin, data: { full_name: fullName.trim(), whatsapp: whatsapp.trim() } } });
    setBusy(false);
    setMessage(error ? error.message : (data.session ? "Akun berhasil dibuat dan kamu sudah masuk." : "Pendaftaran berhasil. Silakan buka email untuk verifikasi akun sebelum masuk."));
  };
  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { setBusy(false); setMessage(error.message); return; }
    try {
      const roleResponse = await fetch("/api/me/role", { headers: { authorization: "Bearer " + data.session.access_token }, cache: "no-store" });
      const roleData = await roleResponse.json();
      if (!roleResponse.ok || !roleData.ok) { setBusy(false); setMessage(roleData.error || "Gagal memeriksa hak akses akun."); return; }
      setBusy(false);
      if (roleData.role === "owner" || roleData.role === "admin") onAuthenticated({ role: roleData.role, displayName: roleData.displayName, email });
      else if (!data.user.email_confirmed_at) setMessage("Email belum diverifikasi. Buka tautan konfirmasi yang dikirim ke email kamu.");
      else onAuthenticated({ role: "member", displayName: roleData.displayName || data.user.user_metadata?.full_name || data.user.email, email });
    } catch { setBusy(false); setMessage("Tidak dapat menghubungi server pemeriksa hak akses. Coba lagi."); }
  };
  return <div className="modal-backdrop" onClick={onClose}><section className="modal" onClick={e => e.stopPropagation()}>
    <button className="modal-close" onClick={onClose}>×</button>
    <div className="eyebrow">AKUN FT SWEBE</div><h2>Selamat datang</h2><p className="muted">Pilih cara masuk atau mendaftar.</p>
    <div className="tabs"><button className={mode === "member" ? "active" : ""} onClick={() => setMode("member")}>Member</button><button className={mode === "guest" ? "active" : ""} onClick={() => setMode("guest")}>Guest</button></div>
    {mode === "member" ? <>
      <div className="tabs"><button type="button" className={accountMode === "login" ? "active" : ""} onClick={() => { setAccountMode("login"); setMessage(""); }}>Masuk</button><button type="button" className={accountMode === "register" ? "active" : ""} onClick={() => { setAccountMode("register"); setMessage(""); setShowForgot(false); }}>Daftar Member</button></div>
      <form onSubmit={accountMode === "login" ? handleLogin : handleRegister}>
        {accountMode === "register" && <>
          <label>Nama lengkap<input type="text" value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Nama lengkap kamu" autoComplete="name" maxLength={100} required /></label>
          <label>Nomor WhatsApp<input type="tel" value={whatsapp} onChange={e => setWhatsapp(e.target.value)} placeholder="Contoh: 081234567890" autoComplete="tel" minLength={9} maxLength={20} required /></label>
        </>}
        <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="nama@email.com" autoComplete="email" required /></label>
        <label>Password<div style={{ position: "relative" }}><input style={{ width: "100%", paddingRight: 48 }} type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} placeholder="Masukkan password" minLength={8} autoComplete={accountMode === "login" ? "current-password" : "new-password"} required /><button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Sembunyikan password" : "Lihat password"} title={showPassword ? "Sembunyikan password" : "Lihat password"} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", border: 0, background: "transparent", color: "#aab6c8", padding: 6, cursor: "pointer" }}>{showPassword ? "🙈" : "👁"}</button></div></label>
        <button className="btn btn-primary btn-wide" disabled={busy}>{busy ? "Memproses..." : accountMode === "login" ? "Masuk sebagai Member" : "Daftar sebagai Member"}</button>
        {message && <p className="form-note" role="status">{message}</p>}
        {accountMode === "login" ? <><button type="button" className="footer-admin" onClick={() => setShowForgot(v => !v)}>Lupa password?</button>{showForgot && <button type="button" className="btn btn-outline btn-wide" disabled={busy} onClick={handleResetRequest}>{busy ? "Mengirim..." : "Kirim tautan reset ke email"}</button>}</> : <p className="form-note">Gunakan email aktif. Kami akan mengirim tautan verifikasi sebelum akun dapat digunakan.</p>}
      </form>
    </> : <div className="guest-panel"><p>Ingin ikut turnamen tanpa membuat akun? Kamu bisa mendaftar sebagai Guest menggunakan data tim dan nomor WhatsApp.</p><button className="btn btn-primary btn-wide" onClick={onGuestDashboard}>Masuk Dashboard Guest</button></div>}
  </section></div>;
}

function AdminChatWidget({url}) {
  const [isOpen, setIsOpen] = useState(false);
  return <div style={{ position: "fixed", right: 12, bottom: "calc(76px + env(safe-area-inset-bottom))", zIndex: 1000, maxWidth: "calc(100vw - 24px)", fontFamily: "inherit" }}>
    {isOpen && <section role="dialog" aria-label="Chat Admin" style={{ width: "min(320px, calc(100vw - 24px))", maxWidth: "100%", marginBottom: 12, overflow: "hidden", border: "1px solid #29443f", borderRadius: 16, background: "#101b25", boxShadow: "0 18px 55px rgba(0,0,0,.48)", color: "#f4f7fb" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", background: "#142630", borderBottom: "1px solid #29443f" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ width: 34, height: 34, display: "grid", placeItems: "center", borderRadius: "50%", background: "#27d99b", color: "#06130f", fontWeight: 900 }}>S</span><div><b style={{ display: "block", fontSize: 14 }}>CHAT ADMIN</b><small style={{ color: "#39dda6", fontSize: 11 }}>SWEBE PORTAL</small></div></div>
        <button type="button" onClick={() => setIsOpen(false)} aria-label="Tutup chat" style={{ border: 0, background: "transparent", color: "#b8c5d2", fontSize: 24, cursor: "pointer" }}>×</button>
      </div>
      <div style={{ padding: 16 }}>
        <div style={{ padding: 12, borderRadius: "4px 14px 14px 14px", background: "#1a2935", color: "#dce6ef", fontSize: 13, lineHeight: 1.6 }}>Halo! Ada yang bisa kami bantu seputar informasi komunitas, jadwal, dan pendaftaran event offline KFF Boyolali?</div>
        <p style={{ margin: "12px 0 0", color: "#9fb0c0", fontSize: 12, lineHeight: 1.5 }}>{url ? "Tim admin siap membantu melalui WhatsApp. Tekan tombol di bawah untuk memulai percakapan." : "WhatsApp Admin belum diatur. Silakan hubungi admin melalui kanal komunitas yang tersedia."}</p>
      </div>
      <div style={{ padding: "0 16px 16px" }}>{url ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={()=>setIsOpen(false)} style={{display:"block",width:"100%",boxSizing:"border-box",textAlign:"center",padding:"12px 14px",borderRadius:10,background:"#28d99d",color:"#071711",fontWeight:900,textDecoration:"none"}}>CHAT VIA WHATSAPP ↗</a> : <button type="button" disabled style={{ width: "100%", padding: "11px 14px", border: 0, borderRadius: 10, background: "#1d5547", color: "#a8c9be", fontWeight: 800, cursor: "not-allowed", opacity: .8 }}>WhatsApp belum diatur</button>}</div>
    </section>}
    <button type="button" onClick={() => setIsOpen(v => !v)} aria-expanded={isOpen} style={{ display: "flex", alignItems: "center", gap: 9, marginLeft: "auto", padding: "11px 14px", border: "1px solid #43e2ad", borderRadius: 999, background: "#28d99d", color: "#071711", boxShadow: "0 8px 28px rgba(0,0,0,.38)", fontWeight: 900, fontSize: 12, letterSpacing: ".04em", maxWidth: "100%", whiteSpace: "nowrap", cursor: "pointer" }}><span style={{ fontSize: 17 }}>☏</span> CHAT ADMIN</button>
  </div>;
}

const DEFAULT_PORTAL_CONFIG = {
  brandName:"SWEBE PORTAL", announcementEnabled:false, announcementTitle:"PENGUMUMAN", announcementText:"",
  showOffline:true, showScrim:true, showCommunity:true, showShop:true, showAbout:true,
  communityBoyolaliUrl:"", scrimGroupUrl:"", channelUrl:"", adminChatUrl:"",
  seoTitle:"SWEBE PORTAL | Free Fire Community", seoDescription:"Portal informasi turnamen dan komunitas Free Fire.",
  footerText:"© SWEBE PORTAL · Powered by KFF Boyolali.", maintenanceEnabled:false, maintenanceMessage:"Website sedang dalam pemeliharaan. Silakan kembali beberapa saat lagi."
};

function OwnerWebsiteSettings({ownerApi}) {
  const [layout,setLayout]=useState({desktop:3,mobile:3});
  const [config,setConfig]=useState(DEFAULT_PORTAL_CONFIG);
  const [busy,setBusy]=useState(false),[configBusy,setConfigBusy]=useState(false),[message,setMessage]=useState(""),[schemaReady,setSchemaReady]=useState(false);
  const [resetText,setResetText]=useState(""),[resetBusy,setResetBusy]=useState(false),[resetResult,setResetResult]=useState(null);
  useEffect(()=>{ownerApi("/api/owner/website-settings").then(r=>{setLayout(r.layout||{desktop:3,mobile:3});setConfig({...DEFAULT_PORTAL_CONFIG,...(r.config||{})});setSchemaReady(r.settingsSchemaReady!==false);if(r.settingsSchemaReady===false)setMessage("Migrasi database belum tersedia.");}).catch(e=>setMessage(e.message));},[]);
  const saveLayout=async()=>{setBusy(true);setMessage("");try{const r=await ownerApi("/api/owner/website-settings",{method:"PUT",body:JSON.stringify({desktop:layout.desktop,mobile:layout.mobile})});setLayout(r.layout);setMessage("Pengaturan kolom berhasil disimpan.");}catch(e){setMessage(e.message);}finally{setBusy(false);}};
  const saveConfig=async()=>{setConfigBusy(true);setMessage("");try{const r=await ownerApi("/api/owner/website-settings/config",{method:"PUT",body:JSON.stringify(config)});setConfig({...DEFAULT_PORTAL_CONFIG,...r.config});setMessage("Pengaturan website berhasil disimpan.");}catch(e){setMessage(e.message);}finally{setConfigBusy(false);}};
  const resetOperationalData=async()=>{if(resetText!=="RESET SWEBE")return;setResetBusy(true);setResetResult(null);setMessage("");try{const r=await ownerApi("/api/owner/website-settings/reset-data",{method:"POST",body:JSON.stringify({confirmation:resetText})});setResetResult(r.counts);setResetText("");setMessage("Reset berhasil. Data operasional sekarang dimulai dari 0.");}catch(e){setMessage(e.message);}finally{setResetBusy(false);}};
  const selectStyle={padding:12,borderRadius:8,border:"1px solid #30445b",background:"#0d1724",color:"#edf4fb",minWidth:150,width:"100%"};
  const inputStyle={...selectStyle,boxSizing:"border-box"};
  const fieldStyle={display:"grid",gap:7,color:"#c6d3df",fontSize:11,fontWeight:800};
  const toggle=(key,label,description)=><label style={{display:"flex",alignItems:"flex-start",gap:10,padding:"10px 0",color:"#c6d3df",fontSize:12,borderBottom:"1px solid #26384c"}}><input type="checkbox" checked={!!config[key]} onChange={e=>setConfig(v=>({...v,[key]:e.target.checked}))}/><span><b>{label}</b>{description&&<small style={{display:"block",color:"#8498ad",fontWeight:400,marginTop:3}}>{description}</small>}</span></label>;
  const field=(key,label,placeholder="",multiline=false)=><label style={fieldStyle}>{label}{multiline?<textarea rows={3} style={inputStyle} value={config[key]||""} placeholder={placeholder} onChange={e=>setConfig(v=>({...v,[key]:e.target.value}))}/>:<input style={inputStyle} value={config[key]||""} placeholder={placeholder} onChange={e=>setConfig(v=>({...v,[key]:e.target.value}))}/>}</label>;
  return <section className="owner-panel owner-module-placeholder">
    <div className="owner-panel-heading"><div><h3>Pengaturan Website</h3><p>Kontrol tampilan dan informasi publik SWEBE PORTAL. Hanya Owner yang dapat mengubahnya.</p></div><span className="owner-data-tag">OWNER ONLY</span></div>
    <div style={{padding:18,display:"grid",gap:18}}>
      <div style={{border:"1px solid #293b50",borderRadius:12,padding:16,background:"#0d1724"}}>
        <b style={{color:"#edf3f8"}}>Tampilan kartu Info Tour Offline BYL</b>
        <p style={{color:"#8ea1b5",fontSize:11,lineHeight:1.7}}>Atur jumlah kartu per baris secara terpisah untuk desktop dan HP.</p>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:14,marginTop:14}}>
          <label style={fieldStyle}>KOLOM DESKTOP<select style={selectStyle} value={layout.desktop} onChange={e=>setLayout(v=>({...v,desktop:e.target.value==="auto"?"auto":Number(e.target.value)}))}><option value="auto">Otomatis</option><option value="3">3 kolom</option><option value="4">4 kolom</option><option value="6">6 kolom</option></select></label>
          <label style={fieldStyle}>KOLOM HP<select style={selectStyle} value={layout.mobile} onChange={e=>setLayout(v=>({...v,mobile:e.target.value==="auto"?"auto":Number(e.target.value)}))}><option value="auto">Otomatis</option>{[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} kolom</option>)}</select></label>
        </div>
        <button type="button" className="admin-submit" style={{marginTop:16}} disabled={busy||!schemaReady} onClick={saveLayout}>{busy?"MENYIMPAN...":"SIMPAN GRID"}</button>
      </div>
      <div style={{border:"1px solid #293b50",borderRadius:12,padding:16,background:"#0d1724",display:"grid",gap:14}}>
        <b style={{color:"#edf3f8"}}>Branding & SEO</b>
        {field("brandName","NAMA BRAND","SWEBE PORTAL")}
        {field("seoTitle","JUDUL SEO")}
        {field("seoDescription","DESKRIPSI SEO","Deskripsi website",true)}
      </div>
      <div style={{border:"1px solid #293b50",borderRadius:12,padding:16,background:"#0d1724",display:"grid",gap:12}}>
        <b style={{color:"#edf3f8"}}>Beranda & modul</b>
        {toggle("showOffline","Tampilkan Info Tour Offline BYL")}
        {toggle("showScrim","Tampilkan Scrim Arena")}
        {toggle("showCommunity","Tampilkan Kabar Komunitas")}
        {toggle("showShop","Aktifkan SWEBE Shop")}
        {toggle("showAbout","Tampilkan Tentang SWEBE")}
      </div>
      <div style={{border:"1px solid #293b50",borderRadius:12,padding:16,background:"#0d1724",display:"grid",gap:14}}>
        <b style={{color:"#edf3f8"}}>Pengumuman beranda</b>
        {toggle("announcementEnabled","Tampilkan banner pengumuman")}
        {field("announcementTitle","JUDUL PENGUMUMAN")}
        {field("announcementText","ISI PENGUMUMAN","Tulis informasi untuk pengunjung...",true)}
      </div>
      <div style={{border:"1px solid #293b50",borderRadius:12,padding:16,background:"#0d1724",display:"grid",gap:14}}>
        <b style={{color:"#edf3f8"}}>Tautan komunitas & WhatsApp</b>
        {field("communityBoyolaliUrl","GRUP FREE FIRE BOYOLALI","https://chat.whatsapp.com/...")}
        {field("scrimGroupUrl","GRUP SCRIM BY SWEBE","https://chat.whatsapp.com/...")}
        {field("channelUrl","SALURAN WHATSAPP","https://whatsapp.com/channel/...")}
        {field("adminChatUrl","CHAT ADMIN","https://wa.me/62...")}
      </div>
      <div style={{border:"1px solid #293b50",borderRadius:12,padding:16,background:"#0d1724",display:"grid",gap:14}}>
        <b style={{color:"#edf3f8"}}>Footer & pemeliharaan</b>
        {field("footerText","TEKS FOOTER")}
        {toggle("maintenanceEnabled","Aktifkan mode maintenance","Pengunjung melihat pesan maintenance. Panel pengelola tetap dapat diakses.")}
        {field("maintenanceMessage","PESAN MAINTENANCE","Website sedang diperbarui...",true)}
      </div>
      <div style={{border:"1px solid #754b45",borderRadius:12,padding:16,background:"rgba(70,28,28,.18)",display:"grid",gap:12}}>
        <div><b style={{color:"#ffd5ca"}}>Reset data operasional</b><p style={{color:"#b99b96",fontSize:11,lineHeight:1.7,margin:"6px 0 0"}}>Khusus Owner. Menghapus data uji coba pembayaran SWEBE PAY dan Tour Offline, pendaftaran Scrim dan Tour Offline, serta data tim Scrim. Event, jadwal sesi, poster, akun, pengaturan website, serta konfigurasi QRIS tetap dipertahankan.</p></div>
        <label style={fieldStyle}>KETIK RESET SWEBE UNTUK MELANJUTKAN<input style={inputStyle} value={resetText} onChange={e=>setResetText(e.target.value)} placeholder="RESET SWEBE" autoComplete="off"/></label>
        <button type="button" className="admin-submit" style={{background:"#8d3434",borderColor:"#a94c4c"}} disabled={resetBusy||resetText!=="RESET SWEBE"} onClick={resetOperationalData}>{resetBusy?"SEDANG RESET...":"RESET DATA UJI COBA"}</button>
        {resetResult&&<p style={{color:"#9fe3c2",fontSize:11,lineHeight:1.7}}>Berhasil direset: {resetResult.payment_transactions||0} pembayaran Scrim, {resetResult.offline_payments||0} pembayaran Tour Offline, {resetResult.registrations||0} pendaftaran Scrim, {resetResult.offline_registrations||0} pendaftaran Tour Offline, {resetResult.teams||0} tim Scrim.</p>}
      </div>
      <button type="button" className="admin-submit" disabled={configBusy||!schemaReady} onClick={saveConfig}>{configBusy?"MENYIMPAN...":"SIMPAN SEMUA PENGATURAN WEBSITE"}</button>
      {message&&<p className="form-note" role="status">{message}</p>}
      <p style={{color:"#8295a9",fontSize:11,lineHeight:1.7}}>Pengaturan ini hanya dapat diubah Owner. Menyembunyikan modul tidak menghapus data turnamen, peserta, atau pembayaran.</p>
    </div>
  </section>;
}

function OwnerDashboard({ role, displayName, email, onSignOut }) {
  const ownerItems = [
    ["overview", "Ringkasan", "▦"], ["participants", "Peserta", "♙"], ["sessions", "Kontrol Sesi", "◷"],
    ["payments", "Pembayaran", "↗"], ["whatsapp", "Link WhatsApp", "☏"], ["admins", "Manajemen Admin", "♧"],
    ["wallet", "Saldo & Transaksi", "▤"], ["promo", "Promo Member", "✦"], ["shop", "SWEBE Shop", "◇"],
    ["offline", "Tour Offline", "⚑"], ["members", "Manajemen Member", "♙"], ["settings", "Pengaturan Website", "⚙"], ["audit", "Audit Aktivitas", "≡"]
  ];
  const adminKeys = new Set(["overview","participants","sessions","payments","whatsapp"]);
  const items = role === "owner" ? ownerItems : ownerItems.filter(([key]) => adminKeys.has(key));
  const [active, setActive] = useState("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dashboardStats, setDashboardStats] = useState(null);
  const [revenuePeriod, setRevenuePeriod] = useState("daily");
  const [sessionRows, setSessionRows] = useState([]);
  const [participantRows, setParticipantRows] = useState([]);
  const [paymentRows, setPaymentRows] = useState([]);
  const [paymentToday, setPaymentToday] = useState({date:"",count:0,total:0});
  const [paymentSourceFilter, setPaymentSourceFilter] = useState("all");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("all");
  const [paymentDateFilter, setPaymentDateFilter] = useState("");
  const [adminRows, setAdminRows] = useState([]);
  const [whatsappRows, setWhatsappRows] = useState([]);
  const [whatsappDrafts, setWhatsappDrafts] = useState({});
  const [adminForm, setAdminForm] = useState({displayName:"",email:"",password:""});
  const [moduleBusy, setModuleBusy] = useState(false);
  const [moduleMessage, setModuleMessage] = useState("");
  const [operationalDateInput, setOperationalDateInput] = useState(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta"}).format(new Date()));
  const ownerApi = async (path, options = {}) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error("Sesi login berakhir. Silakan masuk kembali.");
    const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData; const response = await fetch(path, { ...options, headers: { ...(isFormData ? {} : {"content-type":"application/json"}), authorization:"Bearer "+data.session.access_token, ...(options.headers||{}) }, cache:"no-store" });
    const result = await response.json();
    if (!response.ok || !result.ok) { const detail = result.details ? " (HTTP " + (result.upstreamStatus || response.status) + "): " + result.details : result.upstreamStatus ? " (HTTP " + result.upstreamStatus + ")" : ""; throw new Error((result.error || "Permintaan gagal.") + detail); }
    return result;
  };
  useEffect(() => {
    let alive = true;
    setModuleMessage("");
    if (active === "overview") {
      ownerApi("/api/owner/overview?period="+revenuePeriod).then(r => { if (alive) setDashboardStats(r); }).catch(e => { if (alive) setModuleMessage(e.message); });
    }
    if (active === "participants") {
      setModuleBusy(true);
      ownerApi("/api/owner/participants").then(r => { if (alive) setParticipantRows(r.participants || []); }).catch(e => { if (alive) setModuleMessage(e.message); }).finally(() => { if (alive) setModuleBusy(false); });
    }
    if (active === "payments") {
      setModuleBusy(true);
      ownerApi("/api/owner/payments").then(r => { if (alive) setPaymentRows(r.payments || []); }).catch(e => { if (alive) setModuleMessage(e.message); }).finally(() => { if (alive) setModuleBusy(false); });
    }
    if (active === "sessions") {
      setModuleBusy(true);
      ownerApi("/api/owner/sessions").then(r => { if (alive) setSessionRows(r.sessions || []); }).catch(e => { if (alive) setModuleMessage(e.message); }).finally(() => { if (alive) setModuleBusy(false); });
    }
    if (active === "whatsapp") {
      setModuleBusy(true);
      ownerApi("/api/owner/whatsapp").then(r => { if (alive) { setWhatsappRows(r.sessions||[]); setWhatsappDrafts(Object.fromEntries((r.sessions||[]).map(s=>[s.id,s.whatsapp_group_url||""]))); } }).catch(e => { if (alive) setModuleMessage(e.message); }).finally(() => { if (alive) setModuleBusy(false); });
    }
    if (active === "admins" && role === "owner") {
      setModuleBusy(true);
      ownerApi("/api/owner/admins").then(r => { if (alive) setAdminRows(r.admins || []); }).catch(e => { if (alive) setModuleMessage(e.message); }).finally(() => { if (alive) setModuleBusy(false); });
    }
    return () => { alive = false; };
  }, [active, revenuePeriod]);
  const changeSessionMode = async (sessionId, mode) => {
    setModuleBusy(true); setModuleMessage("");
    try { await ownerApi("/api/owner/session-mode",{method:"POST",body:JSON.stringify({sessionId,mode})}); const r=await ownerApi("/api/owner/sessions"); setSessionRows(r.sessions||[]); setModuleMessage("Mode sesi berhasil diperbarui."); }
    catch(e){setModuleMessage(e.message);}
    finally{setModuleBusy(false);}
  };
  const saveWhatsappLink = async (sessionId) => {
    setModuleBusy(true); setModuleMessage("");
    try { await ownerApi("/api/owner/whatsapp",{method:"PUT",body:JSON.stringify({sessionId,link:whatsappDrafts[sessionId]||""})}); const r=await ownerApi("/api/owner/whatsapp"); setWhatsappRows(r.sessions||[]); setWhatsappDrafts(Object.fromEntries((r.sessions||[]).map(s=>[s.id,s.whatsapp_group_url||""]))); setModuleMessage("Link WhatsApp berhasil disimpan."); }
    catch(e){setModuleMessage(e.message);}
    finally{setModuleBusy(false);}
  };
  const createAdmin = async (e) => {
    e.preventDefault(); setModuleBusy(true); setModuleMessage("");
    try { await ownerApi("/api/owner/admins",{method:"POST",body:JSON.stringify(adminForm)}); setAdminForm({displayName:"",email:"",password:""}); const r=await ownerApi("/api/owner/admins"); setAdminRows(r.admins||[]); setModuleMessage("Akun Admin berhasil dibuat."); }
    catch(e){setModuleMessage(e.message);}
    finally{setModuleBusy(false);}
  };
  const toggleAdmin = async (userId,isActive) => {
    setModuleBusy(true); setModuleMessage("");
    try { await ownerApi("/api/owner/admins",{method:"PATCH",body:JSON.stringify({userId,isActive})}); const r=await ownerApi("/api/owner/admins"); setAdminRows(r.admins||[]); setModuleMessage("Status Admin berhasil diperbarui."); }
    catch(e){setModuleMessage(e.message);}
    finally{setModuleBusy(false);}
  };
  const generateSessions = async () => {
    setModuleBusy(true); setModuleMessage("");
    try { const r=await ownerApi("/api/owner/generate-sessions",{method:"POST",body:JSON.stringify({operationalDate:operationalDateInput})}); const list=await ownerApi("/api/owner/sessions"); setSessionRows(list.sessions||[]); setModuleMessage("Proses selesai. Sesi baru dibuat: "+r.created+"."); }
    catch(e){setModuleMessage(e.message);}
    finally{setModuleBusy(false);}
  };

  const [today, setToday] = useState(() => new Intl.DateTimeFormat("id-ID",{dateStyle:"full",timeZone:"Asia/Jakarta"}).format(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setToday(new Intl.DateTimeFormat("id-ID",{dateStyle:"full",timeZone:"Asia/Jakarta"}).format(new Date())), 60000);
    return () => clearInterval(timer);
  }, []);
  const activeLabel = items.find(([key]) => key === active)?.[1] || "Ringkasan";
  return <div className="owner-layout">
    <aside className={"owner-sidebar" + (sidebarOpen ? " is-open" : "")}>
      <div className="owner-brand"><span className="brand-mark">S</span><div><b>SWEBE</b><small>CONTROL CENTER</small></div></div>
      <div className="owner-profile"><div className="owner-avatar">{(displayName || email || "O").slice(0,1).toUpperCase()}</div><div><b>{displayName || "Pengelola"}</b><small>{role === "owner" ? "OWNER" : "ADMIN"}</small></div></div>
      <div className="owner-nav-label">MENU UTAMA</div>
      <nav className="owner-menu">{items.map(([key,label,icon]) => <button key={key} className={active === key ? "selected" : ""} onClick={() => {setActive(key);setSidebarOpen(false);}}><span className="owner-menu-icon">{icon}</span>{label}{active === key && <i />}</button>)}</nav>
      <div className="owner-sidebar-bottom"><span>FT SWEBE · ADMINISTRATION</span><button onClick={onSignOut}>↪ Keluar akun</button></div>
    </aside>
    {sidebarOpen && <button className="owner-sidebar-scrim" aria-label="Tutup menu" onClick={() => setSidebarOpen(false)} />}
    <main className="owner-main">
      <header className="owner-topbar"><button className="owner-menu-toggle" onClick={() => setSidebarOpen(v => !v)} aria-label="Buka menu">☰</button><div className="owner-breadcrumb"><span>SWEBE PORTAL</span><b>/ {activeLabel}</b></div><div className="owner-top-right"><span className="owner-live-dot" /> SISTEM AKTIF <div className="owner-top-avatar">{(displayName || email || "O").slice(0,1).toUpperCase()}</div></div></header>
      <div className="owner-content">
        <div className="owner-page-heading"><div><div className="eyebrow">PANEL PENGELOLA · {role === "owner" ? "OWNER" : "ADMIN"}</div><h1>{active === "overview" ? "Dashboard Overview" : activeLabel}</h1><p>{active === "overview" ? "Pantau performa Scrim dan Tour Offline dari satu tempat." : "Kelola " + activeLabel.toLowerCase() + " FT SWEBE melalui panel pengelola."}</p></div><div className="owner-date"><small>HARI INI</small><b>{today}</b></div></div>
        {active === "overview" ? <>
          <div className="owner-welcome"><div><span>WELCOME BACK</span><h2>{displayName || "Pengelola"} 👋</h2><p>Pantau ringkasan FT SWEBE dan Tour Offline dalam satu tempat.</p></div><div className="owner-welcome-mark">FT<span>SWEBE</span></div></div>
          <div className="owner-section-title"><div><h2>Ringkasan utama</h2><p>Statistik operasional turnamen</p></div><span className="owner-data-tag">DATA OPERASIONAL</span></div>
          <section className="owner-kpi-grid">
            <article className="owner-kpi-card"><span className="owner-kpi-icon green">♙</span><div><small>TOTAL PENDAFTARAN</small><strong>{dashboardStats ? Number(dashboardStats.stats.participants).toLocaleString("id-ID") : "—"}</strong><em>Peserta Scrim terdaftar</em></div></article>
            <article className="owner-kpi-card"><span className="owner-kpi-icon blue">◷</span><div><small>SESI SCRIM AKTIF</small><strong>{dashboardStats ? Number(dashboardStats.stats.activeSessions).toLocaleString("id-ID") : "—"}</strong><em>Sesi berstatus open</em></div></article>
            <article className="owner-kpi-card"><span className="owner-kpi-icon purple">✓</span><div><small>TRANSAKSI LUNAS</small><strong>{dashboardStats ? Number(dashboardStats.stats.paidPayments + dashboardStats.stats.offlinePaidPayments).toLocaleString("id-ID") : "—"}</strong><em>Scrim dan Tour Offline</em></div></article>
            <article className="owner-kpi-card kpi-revenue"><span className="owner-kpi-icon gold">Rp</span><div><small>TOTAL PEMASUKAN</small><strong>{dashboardStats ? "Rp"+Number(dashboardStats.stats.revenue).toLocaleString("id-ID") : "—"}</strong><em>Akumulasi transaksi lunas</em></div></article>
          </section>
          <section className="owner-revenue-panel">
            <div className="owner-revenue-head"><div><span className="eyebrow">LAPORAN KEUANGAN</span><h2>Analisis Pemasukan</h2><p>Pantau pendapatan Scrim dan Tour Offline dalam satu grafik.</p></div>
              <div className="owner-period-switch" role="group" aria-label="Periode pemasukan">
                <button className={revenuePeriod==="daily"?"active":""} onClick={()=>setRevenuePeriod("daily")}>Harian</button>
                <button className={revenuePeriod==="weekly"?"active":""} onClick={()=>setRevenuePeriod("weekly")}>Mingguan</button>
                <button className={revenuePeriod==="monthly"?"active":""} onClick={()=>setRevenuePeriod("monthly")}>Bulanan</button>
              </div>
            </div>
            <div className="owner-revenue-total"><div><small>TOTAL PERIODE</small><strong>{dashboardStats?.revenueSummary ? "Rp"+Number(dashboardStats.revenueSummary.total).toLocaleString("id-ID") : "—"}</strong></div><div><small>SCRIM</small><b>{dashboardStats?.revenueSummary ? "Rp"+Number(dashboardStats.revenueSummary.scrim).toLocaleString("id-ID") : "—"}</b></div><div><small>TOUR OFFLINE</small><b>{dashboardStats?.revenueSummary ? "Rp"+Number(dashboardStats.revenueSummary.offline).toLocaleString("id-ID") : "—"}</b></div></div>
            <div className="owner-revenue-chart">
              {(dashboardStats?.revenueSeries||[]).map((row,index)=>{const max=Math.max(1,...(dashboardStats?.revenueSeries||[]).map(x=>x.total));const height=Math.max(3,row.total/max*100);return <div className="owner-revenue-column" key={row.key||index} title={row.label+": Rp"+Number(row.total).toLocaleString("id-ID")}>
                <div className="owner-revenue-value">{row.total>0?"Rp"+Number(row.total).toLocaleString("id-ID"):""}</div>
                <div className="owner-revenue-bars"><i className="scrim" style={{height:(row.scrim/max*100)+"%"}}/><i className="offline" style={{height:(row.offline/max*100)+"%"}}/></div>
                <span>{row.label}</span>
              </div>;})}
              {!dashboardStats?.revenueSeries?.length&&<div className="owner-chart-empty">Belum ada transaksi lunas pada periode ini.</div>}
            </div>
            <div className="owner-chart-legend"><span><i className="scrim"/> Scrim</span><span><i className="offline"/> Tour Offline</span><small>{revenuePeriod==="daily"?"14 hari terakhir":revenuePeriod==="weekly"?"8 minggu terakhir":"12 bulan terakhir"}</small></div>
          </section>
          <section className="owner-secondary-grid">
            <article className="owner-secondary-card"><div className="owner-secondary-icon green">Rp</div><div><small>PEMASUKAN SCRIM</small><strong>{dashboardStats ? "Rp"+Number(dashboardStats.stats.scrimRevenue||0).toLocaleString("id-ID") : "—"}</strong><em>Seluruh transaksi lunas</em></div></article>
            <article className="owner-secondary-card"><div className="owner-secondary-icon blue">Rp</div><div><small>PEMASUKAN TOUR OFFLINE</small><strong>{dashboardStats ? "Rp"+Number(dashboardStats.stats.offlineRevenue||0).toLocaleString("id-ID") : "—"}</strong><em>{dashboardStats?.stats.offlinePaidPayments??"—"} transaksi lunas</em></div></article>
            <article className="owner-secondary-card"><div className="owner-secondary-icon purple">⚑</div><div><small>EVENT SEDANG BERJALAN</small><strong>{dashboardStats?.stats.runningOfflineEvents??"—"}</strong><em>Event offline berstatus open</em></div></article>
            <article className="owner-secondary-card"><div className="owner-secondary-icon gold">✓</div><div><small>EVENT DITUTUP</small><strong>{dashboardStats?.stats.closedOfflineEvents??"—"}</strong><em>Data tetap tersimpan</em></div></article>
            <article className="owner-secondary-card"><div className="owner-secondary-icon green">♙</div><div><small>PENDAFTAR TOUR OFFLINE</small><strong>{dashboardStats?.stats.offlineRegistrations??"—"}</strong><em>Total data pendaftaran</em></div></article>
          </section>
          {moduleMessage && <p className="form-note" role="status">{moduleMessage}</p>}
          <div className="owner-overview-grid">
            <section className="owner-panel"><div className="owner-panel-heading"><div><h3>Aktivitas terbaru</h3><p>Catatan kegiatan sistem</p></div><span>LIVE</span></div><div className="owner-empty"><span>▤</span><b>Belum ada aktivitas untuk ditampilkan</b><p>Aktivitas pendaftaran, pembayaran, dan perubahan sesi akan muncul di sini.</p></div></section>
            <section className="owner-panel"><div className="owner-panel-heading"><div><h3>Akses cepat</h3><p>Menu yang sering digunakan</p></div></div><div className="owner-quick-list">{items.filter(([key]) => ["participants","sessions","payments","admins"].includes(key)).map(([key,label,icon]) => <button key={key} onClick={() => setActive(key)}><span>{icon}</span><b>{label}</b><i>↗</i></button>)}</div></section>
          </div>
          <div className="owner-bottom-note"><span>ⓘ</span><p><b>Informasi:</b> Ringkasan pemasukan menggabungkan Scrim dan Tour Offline. Grafik dapat difilter berdasarkan pemasukan harian, mingguan, atau bulanan.</p></div>
        </> : active === "participants" ? <section className="owner-panel owner-module-placeholder">
          <div className="owner-panel-heading"><div><h3>Data Pendaftar FT SWEBE</h3><p>Data pendaftaran langsung dari Supabase · Maksimal 200 data terbaru</p></div><span className="owner-data-tag">DATABASE LIVE</span></div>
          <div style={{padding:16,overflowX:"auto"}}>{moduleMessage&&<p className="form-note" role="status">{moduleMessage}</p>}<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}><b>{participantRows.length} pendaftaran</b><button className="owner-back-button" disabled={moduleBusy} onClick={()=>{setModuleBusy(true);ownerApi("/api/owner/participants").then(r=>setParticipantRows(r.participants||[])).catch(e=>setModuleMessage(e.message)).finally(()=>setModuleBusy(false));}}>Muat Ulang</button></div><table style={{width:"100%",borderCollapse:"collapse",minWidth:760,fontSize:12}}><thead><tr>{["KODE","NAMA TIM","KAPTEN","WHATSAPP","SESI","STATUS","DIBUAT"].map(x=><th key={x} style={{textAlign:"left",padding:11,borderBottom:"1px solid #293b50",color:"#8ea1b5"}}>{x}</th>)}</tr></thead><tbody>{participantRows.map(p=><tr key={p.id}>{[p.registration_code||"—",p.team?.team_name||"—",p.team?.captain_name||"—",p.team?.whatsapp||"—",p.session?.session_name||"—",p.status||"—",p.created_at?new Date(p.created_at).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"}):"—"].map((v,i)=><td key={i} style={{padding:11,borderBottom:"1px solid #223247",color:i===5&&String(v).toLowerCase()==="confirmed"?"#55e6b0":"#d7e1eb",whiteSpace:"nowrap"}}>{v}</td>)}</tr>)}</tbody></table>{!participantRows.length&&!moduleBusy&&<div className="admin-empty">Belum ada data pendaftaran.</div>}</div>
        </section> : active === "payments" ? <section className="owner-payments-page">
          <div className="owner-payments-summary">
            <article className="owner-payment-today"><span>PEMASUKAN HARI INI · WIB</span><strong>Rp{Number(paymentToday.total||0).toLocaleString("id-ID")}</strong><small>{paymentToday.count||0} transaksi lunas · {paymentToday.date||"Memuat tanggal"}</small></article>
            <article><span>SELURUH TRANSAKSI</span><strong>{paymentRows.length.toLocaleString("id-ID")}</strong><small>Scrim dan Tour Offline</small></article>
            <article><span>TRANSAKSI LUNAS</span><strong>{paymentRows.filter(p=>String(p.status).toLowerCase()==="paid").length.toLocaleString("id-ID")}</strong><small>Berhasil diterima</small></article>
            <article><span>MENUNGGU PEMBAYARAN</span><strong>{paymentRows.filter(p=>String(p.status).toLowerCase()==="pending").length.toLocaleString("id-ID")}</strong><small>Belum masuk sebagai pemasukan</small></article>
          </div>
          <div className="owner-panel owner-payment-history">
            <div className="owner-panel-heading"><div><h3>Semua Transaksi Pembayaran</h3><p>Riwayat gabungan SWEBE PAY / Scrim dan Tour Offline. Data tersimpan lintas hari; pergantian tanggal hanya mengubah ringkasan hari ini.</p></div><span className="owner-data-tag">DATABASE LIVE</span></div>
            <div className="owner-payment-toolbar">
              <label>TANGGAL<input type="date" value={paymentDateFilter} onChange={e=>setPaymentDateFilter(e.target.value)}/></label>
              <label>SUMBER<select value={paymentSourceFilter} onChange={e=>setPaymentSourceFilter(e.target.value)}><option value="all">Semua sumber</option><option value="scrim">Scrim / FT SWEBE</option><option value="offline">Tour Offline</option></select></label>
              <label>STATUS<select value={paymentStatusFilter} onChange={e=>setPaymentStatusFilter(e.target.value)}><option value="all">Semua status</option><option value="paid">Lunas</option><option value="pending">Pending</option><option value="expired">Expired</option><option value="failed">Gagal</option></select></label>
              <button className="owner-back-button" disabled={moduleBusy} onClick={()=>{setModuleBusy(true);ownerApi("/api/owner/payments").then(r=>{setPaymentRows(r.payments||[]);setPaymentToday(r.today||{date:"",count:0,total:0});}).catch(e=>setModuleMessage(e.message)).finally(()=>setModuleBusy(false));}}>↻ Muat Ulang</button>
            </div>
            {moduleMessage&&<p className="form-note" role="status">{moduleMessage}</p>}
            {(()=>{const rows=paymentRows.filter(p=>(paymentSourceFilter==="all"||p.source===paymentSourceFilter)&&(paymentStatusFilter==="all"||String(p.status).toLowerCase()===paymentStatusFilter)&&(!paymentDateFilter||new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(p.paid_at||p.created_at))===paymentDateFilter));const received=rows.filter(p=>String(p.status).toLowerCase()==="paid").reduce((n,p)=>n+Number(p.amount||0),0);return <><div className="owner-payment-result"><b>{rows.length.toLocaleString("id-ID")} transaksi ditemukan</b><span>Nominal lunas pada hasil filter: <strong>Rp{received.toLocaleString("id-ID")}</strong></span></div><div className="owner-payment-table-wrap"><table className="owner-payment-table"><thead><tr>{["KODE / ORDER","SUMBER","REFERENSI","NOMINAL","STATUS","WAKTU DIBAYAR"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(p=><tr key={p.source+"-"+p.id}><td><b>{p.code||"—"}</b><small>{p.detail||"—"}</small></td><td><span className={"owner-source-pill "+p.source}>{p.source_label}</span></td><td className="owner-payment-reference">{p.provider_reference||p.order_id||"—"}</td><td className="owner-payment-amount">Rp{Number(p.amount||0).toLocaleString("id-ID")}</td><td><span className={"owner-payment-status "+String(p.status).toLowerCase()}>{String(p.status||"unknown").toUpperCase()}</span></td><td>{p.paid_at?new Date(p.paid_at).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"}):"—"}</td></tr>)}</tbody></table>{!rows.length&&<div className="admin-empty">Tidak ada transaksi sesuai filter.</div>}</div></>})()}
          </div>
        </section> : active === "sessions" ? <section className="owner-panel owner-module-placeholder"><div className="owner-panel-heading"><div><h3>Kontrol Sesi FT 5K</h3><p>Buka/tutup pendaftaran manual atau gunakan jadwal otomatis</p></div><span className="owner-data-tag">DATABASE LIVE</span></div><div style={{padding:18}}><div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",marginBottom:16}}><input type="date" value={operationalDateInput} onChange={e=>setOperationalDateInput(e.target.value)} style={{padding:10,borderRadius:7,border:"1px solid #31445b",background:"#0d1724",color:"#eaf1f7"}}/><button className="owner-back-button" disabled={moduleBusy} onClick={generateSessions}>Buat Sesi Harian</button><button className="owner-back-button" disabled={moduleBusy} onClick={()=>ownerApi("/api/owner/sessions").then(r=>setSessionRows(r.sessions||[])).catch(e=>setModuleMessage(e.message))}>Muat Ulang</button></div>{moduleMessage&&<p className="form-note" role="status">{moduleMessage}</p>}{moduleBusy&&<p className="form-note">Memproses...</p>}<div style={{display:"grid",gap:9}}>{sessionRows.map(s=><div key={s.id} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:12,alignItems:"center",padding:13,border:"1px solid #293b50",borderRadius:9,background:"#0d1724"}}><div><b style={{display:"block",fontSize:12}}>{s.session_name}</b><small style={{color:"#8ea1b5"}}>{s.operational_date} · {new Date(s.starts_at).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jakarta"})} WIB · {s.reserved_teams}/{s.max_teams} tim · {s.display_status}</small></div><div style={{display:"flex",gap:5,flexWrap:"wrap",justifyContent:"flex-end"}}>{["auto","open","closed"].map(mode=><button key={mode} disabled={moduleBusy||s.registration_mode===mode} onClick={()=>changeSessionMode(s.id,mode)} style={{padding:"7px 9px",borderRadius:6,border:"1px solid #345044",background:s.registration_mode===mode?"#1c4b3c":"#142333",color:s.registration_mode===mode?"#55e6b0":"#c3d1df",fontSize:9,fontWeight:800}}>{mode==="auto"?"AUTO":mode==="open"?"BUKA":"TUTUP"}</button>)}</div></div>)}</div>{!sessionRows.length&&!moduleBusy&&<p className="form-note">Belum ada sesi di database untuk dimuat.</p>}</div></section> : active === "whatsapp" ? <section className="owner-panel owner-module-placeholder"><div className="owner-panel-heading"><div><h3>Link WhatsApp per Sesi</h3><p>Atur tautan grup untuk setiap jadwal FT 5K</p></div><span className="owner-data-tag">DATABASE LIVE</span></div><div className="wa-session-manager"><div className="wa-manager-note"><b>Pengaturan grup peserta</b><span>Gunakan link undangan grup WhatsApp. Simpan link berbeda untuk setiap sesi.</span></div>{moduleMessage&&<p className="form-note" role="status">{moduleMessage}</p>}{moduleBusy&&<p className="form-note">Memuat / menyimpan data...</p>}<div className="wa-session-grid">{whatsappRows.map(s=><article className="wa-session-card" key={s.id}><div className="wa-session-card-head"><div><b>{s.session_name}</b><small>{new Date(s.operational_date+"T12:00:00+07:00").toLocaleDateString("id-ID",{weekday:"long",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Asia/Jakarta"})} · {new Date(s.starts_at).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jakarta"})} WIB</small></div><span className={whatsappDrafts[s.id]?"wa-link-state ready":"wa-link-state empty"}>{whatsappDrafts[s.id]?"LINK TERPASANG":"BELUM ADA LINK"}</span></div><label className="wa-link-field"><span>Link grup WhatsApp</span><input type="url" value={whatsappDrafts[s.id]||""} onChange={e=>setWhatsappDrafts(v=>({...v,[s.id]:e.target.value}))} placeholder="https://chat.whatsapp.com/..." /></label><div className="wa-card-actions"><button type="button" className="wa-save-button" disabled={moduleBusy} onClick={()=>saveWhatsappLink(s.id)}>Simpan Link</button>{whatsappDrafts[s.id]&&<button type="button" className="wa-clear-button" disabled={moduleBusy} onClick={()=>setWhatsappDrafts(v=>({...v,[s.id]:""}))}>Kosongkan</button>}</div></article>)}</div>{!whatsappRows.length&&!moduleBusy&&<div className="admin-empty">Belum ada sesi di database. Buat sesi harian terlebih dahulu di menu Kontrol Sesi.</div>}</div></section> : active === "admins" && role === "owner" ? <section className="owner-panel owner-module-placeholder"><div className="owner-panel-heading"><div><h3>Manajemen Admin</h3><p>Buat akun Admin dan atur akses pengelola</p></div><span className="owner-data-tag">OWNER ONLY</span></div><div className="admin-management"><form className="admin-create-form" onSubmit={createAdmin}><label><span>Nama Admin</span><input value={adminForm.displayName} onChange={e=>setAdminForm(v=>({...v,displayName:e.target.value}))} required placeholder="Contoh: Admin Turnamen"/></label><label><span>Email Login</span><input type="email" value={adminForm.email} onChange={e=>setAdminForm(v=>({...v,email:e.target.value}))} required placeholder="admin@email.com"/></label><label><span>Password Awal</span><input type="password" minLength={8} value={adminForm.password} onChange={e=>setAdminForm(v=>({...v,password:e.target.value}))} required placeholder="Minimal 8 karakter"/></label><button className="admin-submit" disabled={moduleBusy}>{moduleBusy?"MENYIMPAN...":"＋ TAMBAH ADMIN"}</button></form>{moduleMessage&&<p className="form-note" role="status">{moduleMessage}</p>}{moduleBusy&&<p className="form-note">Memproses...</p>}<div className="admin-list-heading"><div><h4>Daftar Admin</h4><p>{adminRows.length} akun terdaftar</p></div></div><div className="admin-list">{adminRows.map(a=><div className="admin-row" key={a.user_id}><div className="admin-avatar">{(a.display_name||"A").slice(0,1).toUpperCase()}</div><div className="admin-info"><b>{a.display_name||"Admin"}</b><small>ADMIN · {a.is_active?"AKTIF":"NONAKTIF"}</small></div><span className={"admin-status "+(a.is_active?"active":"inactive")}>{a.is_active?"Aktif":"Nonaktif"}</span><button className="admin-toggle" disabled={moduleBusy} onClick={()=>toggleAdmin(a.user_id,!a.is_active)}>{a.is_active?"Nonaktifkan":"Aktifkan"}</button></div>)}</div>{!adminRows.length&&!moduleBusy&&<div className="admin-empty">Belum ada Admin. Tambahkan akun pertama melalui formulir di atas.</div>}</div></section> : active === "offline" && role === "owner" ? <OfflineTournamentManager ownerApi={ownerApi} role={role} /> : active === "settings" && role === "owner" ? <OwnerWebsiteSettings ownerApi={ownerApi} /> : active === "members" && role === "owner" ? <div className="owner-panel"><div className="owner-panel-heading"><div><h3>Manajemen Member</h3><p>Kontrol akun Member FT SWEBE.</p></div><span className="owner-data-tag">MEMBER CONTROL</span></div><MemberManagement ownerApi={ownerApi} role={role} /></div> : <section className="owner-panel owner-module-placeholder"><div className="owner-panel-heading"><div><h3>Modul {activeLabel}</h3><p>Area kerja {role === "owner" ? "Owner" : "Admin"}</p></div><span className="owner-data-tag">DALAM PENGEMBANGAN</span></div><div className="owner-empty"><span>{items.find(([key])=>key===active)?.[2]}</span><b>Modul {activeLabel} sedang disiapkan</b><p>Halaman ini akan dihubungkan ke database dengan pemeriksaan hak akses sesuai peran. Data belum ditampilkan sebelum fungsi backend siap.</p><button className="owner-back-button" onClick={() => setActive("overview")}>Kembali ke Ringkasan</button></div></section>}
        <footer className="owner-footer"><span>© {new Date().getFullYear()} FT SWEBE · CONTROL CENTER</span><span>SECURE ADMIN WORKSPACE</span></footer>
      </div>
    </main>
  </div>;
}

export default function App() {
  const [modal, setModal] = useState("");
  const [activePanel, setActivePanel] = useState("");
  const [portalConfig,setPortalConfig] = useState(DEFAULT_PORTAL_CONFIG);
  useEffect(()=>{let alive=true;fetch("/api/public/portal-settings",{cache:"no-store"}).then(r=>r.json()).then(r=>{if(alive&&r.ok)setPortalConfig({...DEFAULT_PORTAL_CONFIG,...(r.config||{})});}).catch(()=>{});return()=>{alive=false;};},[]);
  useEffect(()=>{if(portalConfig.seoTitle)document.title=portalConfig.seoTitle;const meta=document.querySelector('meta[name="description"]');if(meta&&portalConfig.seoDescription)meta.setAttribute("content",portalConfig.seoDescription);},[portalConfig.seoTitle,portalConfig.seoDescription]);
  const [registrationSession, setRegistrationSession] = useState(null);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [staffAccount, setStaffAccount] = useState(null);
  const [memberAccount, setMemberAccount] = useState(null);
  const [guestDashboardOpen, setGuestDashboardOpen] = useState(false);
  const [guestAccessCode, setGuestAccessCode] = useState("");
  const [publicSessions, setPublicSessions] = useState([]);
  const [publicSessionsLoading, setPublicSessionsLoading] = useState(true);
  const [publicSessionsError, setPublicSessionsError] = useState("");
  const openPanel = (panel) => setActivePanel(panel);
  useEffect(() => {
    let alive = true;
    const loadSessions = async () => {
      try {
        const response = await fetch("/api/public/sessions",{cache:"no-store"});
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || "Gagal memuat jadwal.");
        if (alive) { setPublicSessions(result.sessions || []); setPublicSessionsError(""); }
      } catch (error) { if (alive) setPublicSessionsError(error.message || "Gagal memuat jadwal."); }
      finally { if (alive) setPublicSessionsLoading(false); }
    };
    loadSessions();
    const unsubscribe = subscribeToSwebeUpdates(({table}) => { if (["sessions","registrations","payments"].includes(table)) loadSessions(); });
    const timer = setInterval(loadSessions,30000);
    return () => { alive = false; clearInterval(timer); unsubscribe(); };
  }, []);

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") { setRecoveryMode(true); setModal(""); }
    });
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const session = data.session;
      if (!session || !alive) return;
      try {
        const response = await fetch("/api/me/role", { headers: { authorization: "Bearer " + session.access_token }, cache: "no-store" });
        const result = await response.json();
        if (alive && response.ok && result.ok && ["owner", "admin"].includes(result.role)) {
          setStaffAccount({ role: result.role, displayName: result.displayName, email: session.user.email });
          setModal("dashboard");
        } else if (alive && response.ok && result.ok && result.role === "member" && session.user.email_confirmed_at) {
          setMemberAccount({ displayName: result.displayName || session.user.user_metadata?.full_name || session.user.email, email: session.user.email });
        }
      } catch { /* Keep the public page available if role verification is unavailable. */ }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);
  const saveNewPassword = async (e) => {
    e.preventDefault(); setRecoveryMessage("");
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setRecoveryMessage(error ? error.message : "Password akun berhasil diperbarui. Silakan masuk kembali.");
    if (!error) { setRecoveryMode(false); setNewPassword(""); await supabase.auth.signOut(); }
  };
  // Portal dibuka dari bagian paling atas; FT 5K tetap tersedia di sistem dan panel pengelola.
  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    if (!activePanel) return;
    const target = document.getElementById(activePanel);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activePanel]);
  const operationalDate = useMemo(() => new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: "Asia/Jakarta" }).format(new Date()), []);
  const [clock, setClock] = useState(() => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setClock(new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date())), 30000);
    return () => clearInterval(timer);
  }, []);
  if (staffAccount) return <OwnerDashboard {...staffAccount} onSignOut={async () => { await supabase.auth.signOut(); setStaffAccount(null); setModal(""); }} />;
  return <div className="app-shell">
    <Header onLogin={() => setModal("login")} onNavigate={openPanel} memberAccount={memberAccount} onAccount={() => setModal("member")} brandName={portalConfig.brandName} showOffline={portalConfig.showOffline} />
    <main>
      {portalConfig.maintenanceEnabled ? <section className="section"><div className="container portal-extra-card"><div className="eyebrow">SWEBE PORTAL</div><h2>SEDANG <span>PEMELIHARAAN</span></h2><p className="muted">{portalConfig.maintenanceMessage}</p></div></section> : <><section className="hero portal-hero"><div className="container hero-grid">
        <div><div className="eyebrow"><span className="pulse" /> COMMUNITY PORTAL · POWERED BY KFF BOYOLALI</div><h1>ONE PORTAL<br/><span>ONE COMMUNITY.</span></h1><p className="hero-copy">Temukan informasi kegiatan, turnamen offline, ruang latihan scrim, dan aktivitas komunitas dalam satu portal. SWEBE hadir untuk menghubungkan pemain, tim, dan komunitas.</p><div className="hero-actions"><button className="btn btn-primary" onClick={() => openPanel("offline")}>INFO TOUR OFFLINE <span>↗</span></button><button className="btn btn-outline" onClick={() => openPanel("komunitas")}>GABUNG KOMUNITAS</button></div><div className="portal-powered"><img className="powered-kff-logo" src={KFF_LOGO_DATA} alt="Logo KFF Boyolali" /><b>POWERED BY KFF BOYOLALI</b></div></div>
        <div className="hero-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-emblem"><span>S</span><b>SWEBE</b><small>COMMUNITY PORTAL</small></div><div className="floating-tag tag-top">✦ INFORMASI KOMUNITAS</div><div className="floating-tag tag-bottom">CONNECT · SHARE · GROW</div></div>
      </div></section>
      {portalConfig.announcementEnabled && <section className="section"><div className="container portal-extra-card"><div className="eyebrow">{portalConfig.announcementTitle||"PENGUMUMAN"}</div><p className="muted">{portalConfig.announcementText}</p></div></section>}
      <section className="portal-info section" id="informasi"><div className="container"><div className="section-heading"><div><div className="eyebrow">UPDATE & PENGUMUMAN</div><h2>INFORMASI <span>TERBARU</span></h2><p className="muted">Pilih informasi untuk menuju halaman layanan dan aktivitas komunitas terkait.</p></div></div>
        <div className="portal-info-grid">
          {portalConfig.showOffline && <button className="portal-info-card kff-card" onClick={() => openPanel("offline")}><span className="portal-info-tag">INFO TOUR OFFLINE BOYOLALI</span><strong>KFF <em>BOYOLALI</em></strong><b>Informasi Turnamen Offline</b><p>Jadwal, poster, ketentuan, kuota, dan pendaftaran turnamen offline KFF Boyolali.</p><small>BUKA HALAMAN EVENT KFF BOYOLALI ↗</small></button>}
          {portalConfig.showShop && <button className="portal-info-card shop-card" onClick={() => openPanel("shop")}><span className="portal-info-tag">MERCHANDISE & KEBUTUHAN GAMING</span><strong>SWEBE <em>SHOP</em></strong><b>Produk & Merchandise</b><p>Jelajahi produk dan kebutuhan komunitas SWEBE.</p><small>JELAJAHI SWEBE SHOP ↗</small></button>}
          {portalConfig.showScrim && <div className="portal-info-card scrim-card"><span className="portal-info-tag">RUANG LATIHAN KOMUNITAS</span><strong>SCRIM <em>ARENA</em></strong><b>Scrim by SWEBE</b><p>Tempat latihan tim, mengasah strategi, mencari lawan tanding, dan membangun chemistry sebelum kompetisi.</p><small>COMING SOON</small></div>}
          {portalConfig.showCommunity && <button className="portal-info-card community-card" onClick={() => openPanel("komunitas")}><span className="portal-info-tag">KABAR & AKTIVITAS</span><strong>KABAR <em>KOMUNITAS</em></strong><b>Aktivitas Komunitas</b><p>Ikuti kabar terbaru, kegiatan anggota, dokumentasi keseruan, dan cerita dari komunitas Free Fire.</p><small>JELAJAHI KOMUNITAS ↗</small></button>}
        </div>
      </div></section>
      {portalConfig.showOffline && <OfflinePublicEvents guestAccessCode={guestAccessCode} />}
      {portalConfig.showShop && activePanel === "shop" && <section className="portal-extra section" id="shop"><div className="container portal-extra-card"><div><div className="eyebrow">MERCHANDISE & KEBUTUHAN GAMING</div><h2>SWEBE <span>SHOP</span></h2><p className="muted">Katalog produk dan merchandise SWEBE akan ditampilkan di sini.</p></div><span className="portal-extra-tag">SEGERA HADIR</span></div></section>}
      {portalConfig.showAbout && <section className="benefits section" id="tentang"><div className="container benefit-grid"><div><div className="eyebrow">TENTANG SWEBE</div><h2>One Portal.<br/><span>One Community.</span></h2><p className="muted">SWEBE adalah portal informasi dan ruang terhubung bagi pemain, tim, serta komunitas Free Fire. Temukan turnamen offline, aktivitas komunitas, dan ruang latihan scrim dalam satu tempat.</p></div><div className="benefit-card"><b>01 / INFORMASI</b><h3>Info Terpusat</h3><p>Informasi kegiatan dan turnamen komunitas dapat ditemukan melalui satu portal.</p></div><div className="benefit-card"><b>02 / KOMPETISI</b><h3>Turnamen Offline</h3><p>Lihat poster, ketentuan, kuota, dan lakukan pendaftaran event secara online.</p></div><div className="benefit-card"><b>03 / KOMUNITAS</b><h3>Connect · Share · Grow</h3><p>Terhubung dengan komunitas, berbagi aktivitas, dan berkembang bersama.</p></div></div></section>}
      {portalConfig.showCommunity && activePanel === "komunitas" && <section className="community section" id="komunitas"><div className="container community-box"><div><div className="eyebrow">GABUNG KOMUNITAS</div><h2>Join <span>Group WA.</span></h2><p className="muted">Ikuti informasi turnamen dan komunitas Free Fire Boyolali.</p></div><div className="community-links">{[["Grup Free Fire Boyolali",portalConfig.communityBoyolaliUrl],["Grup Scrim by SWEBE",portalConfig.scrimGroupUrl],["Saluran WA KFF BYL",portalConfig.channelUrl]].map(([label,url])=>url?<a key={label} href={url} target="_blank" rel="noopener noreferrer" className="community-link-button" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"13px 16px",borderRadius:12,border:"1px solid #315064",background:"linear-gradient(135deg,#142a36,#10232d)",color:"#eaf5f5",textDecoration:"none",fontWeight:800,boxShadow:"0 6px 18px rgba(0,0,0,.14)"}}><span>{label}</span><b style={{color:"#35dda7",fontSize:11,whiteSpace:"nowrap"}}>GABUNG ↗</b></a>:<div key={label} className="community-link-button is-disabled" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"13px 16px",borderRadius:12,border:"1px solid #293b50",background:"#101b27",color:"#8295a9"}}><span>{label}</span><b style={{fontSize:10}}>SEGERA HADIR</b></div>)}</div></div></section>}
      </>}
    </main>
    <footer><div className="container footer-row"><Brand brandName={portalConfig.brandName} /><span>{portalConfig.footerText}</span></div></footer>
    {registrationSession && <RegistrationModal session={registrationSession} guestAccessCode={guestAccessCode} onClose={() => setRegistrationSession(null)} />}
    {modal === "login" && <LoginModal onClose={() => setModal("")} onGuestDashboard={() => { setModal(""); setGuestDashboardOpen(true); }} onAuthenticated={(account) => { if(account.role === "member"){setMemberAccount(account);setModal("");}else{setStaffAccount(account);setModal("dashboard");} }} />}
    {guestDashboardOpen && <GuestDashboard onAuthenticated={setGuestAccessCode} onClose={() => setGuestDashboardOpen(false)} />}
    {modal === "member" && <MemberDashboard onClose={() => setModal("")} onSignOut={async () => { await supabase.auth.signOut(); setMemberAccount(null); setModal(""); }} />}
    {recoveryMode && <div className="modal-backdrop"><section className="modal"><div className="eyebrow">PEMULIHAN AKUN</div><h2>Buat password baru</h2><p className="muted">Masukkan password baru untuk akun SWEBE.</p><form onSubmit={saveNewPassword}><label>Password baru<input type="password" minLength={8} value={newPassword} onChange={e => setNewPassword(e.target.value)} required /></label><button className="btn btn-primary btn-wide">Simpan password baru</button></form>{recoveryMessage && <p className="form-note">{recoveryMessage}</p>}</section></div> }
    <AdminChatWidget url={portalConfig.adminChatUrl} />
  </div>;
}