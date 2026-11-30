import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase.js";

const sessions = [
  ["12:00", "SIANG", 8], ["13:00", "SIANG", 5], ["14:00", "SIANG", 12],
  ["15:00", "SIANG", 3], ["16:00", "SIANG", 0], ["19:00", "MALAM", 9],
  ["20:00", "MALAM", 6], ["21:00", "MALAM", 12], ["22:00", "MALAM", 2],
  ["23:00", "MALAM", 0], ["00:00", "MALAM", 0]
];

function Brand() {
  return <div className="brand"><span className="brand-mark">S</span><span><b>SWEBE PORTAL</b></span></div>;
}

function Header({ onLogin, onNavigate }) {
  return <header className="topbar"><div className="container nav">
    <a className="brand-link" href="#"><Brand /></a>
    <nav className="portal-nav"><a href="#jadwal">SESI FT 5K</a><button type="button" onClick={() => onNavigate("offline")}>INFO OFFLINE BYL</button><button type="button" onClick={() => onNavigate("komunitas")}>GRUB KOMUNITAS</button><button type="button" onClick={() => onNavigate("shop")}>SWEBE SHOP</button><a href="#tentang">TENTANG</a></nav>
    <button className="btn btn-outline" onClick={onLogin}>Masuk / Daftar</button>
  </div></header>;
}

function SessionCard({ session }) {
  const [time, period, teams] = session;
  const full = teams >= 12;
  return <article className="session-card">
    <div className="session-top"><span className="session-period">{period}</span><span className={full ? "status full" : "status open"}>{full ? "FULL SLOT" : "OPEN"}</span></div>
    <div className="session-time">{time}</div>
    <div className="capacity"><div className="capacity-label"><span>Slot terisi</span><b>{teams}/12</b></div><div className="track"><span style={{ width: (teams / 12 * 100) + "%" }} /></div></div>
    <button className="btn btn-small btn-primary" disabled={full} onClick={() => alert("Form pendaftaran akan dihubungkan pada tahap berikutnya.")}>{full ? "Slot Penuh" : "Daftar Tim"}</button>
  </article>;
}

function LoginModal({ onClose, onAuthenticated }) {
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
    if (!email) { setMessage("Masukkan email akun Owner terlebih dahulu."); return; }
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
      else setMessage("Berhasil masuk sebagai Member.");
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
    </> : <div className="guest-panel"><p>Ingin ikut turnamen tanpa membuat akun? Kamu bisa mendaftar sebagai Guest menggunakan data tim dan nomor WhatsApp.</p><button className="btn btn-primary btn-wide" onClick={() => alert("Form Guest akan dibuat pada tahap berikutnya.")}>Lanjut sebagai Guest</button></div>}
    <p className="form-note">Login Owner dan Admin menggunakan akun pengelola khusus.</p>
  </section></div>;
}

function AdminChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  return <div style={{ position: "fixed", right: 12, bottom: "calc(76px + env(safe-area-inset-bottom))", zIndex: 1000, maxWidth: "calc(100vw - 24px)", fontFamily: "inherit" }}>
    {isOpen && <section role="dialog" aria-label="Chat Admin" style={{ width: "min(320px, calc(100vw - 24px))", maxWidth: "100%", marginBottom: 12, overflow: "hidden", border: "1px solid #29443f", borderRadius: 16, background: "#101b25", boxShadow: "0 18px 55px rgba(0,0,0,.48)", color: "#f4f7fb" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", background: "#142630", borderBottom: "1px solid #29443f" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ width: 34, height: 34, display: "grid", placeItems: "center", borderRadius: "50%", background: "#27d99b", color: "#06130f", fontWeight: 900 }}>S</span><div><b style={{ display: "block", fontSize: 14 }}>CHAT ADMIN</b><small style={{ color: "#39dda6", fontSize: 11 }}>SWEBE PORTAL</small></div></div>
        <button type="button" onClick={() => setIsOpen(false)} aria-label="Tutup chat" style={{ border: 0, background: "transparent", color: "#b8c5d2", fontSize: 24, cursor: "pointer" }}>×</button>
      </div>
      <div style={{ padding: 16 }}>
        <div style={{ padding: 12, borderRadius: "4px 14px 14px 14px", background: "#1a2935", color: "#dce6ef", fontSize: 13, lineHeight: 1.6 }}>Halo! Ada yang bisa kami bantu seputar jadwal dan pendaftaran FT SWEBE?</div>
        <p style={{ margin: "12px 0 0", color: "#9fb0c0", fontSize: 12, lineHeight: 1.5 }}>Chat WhatsApp Admin akan segera tersedia di sini.</p>
      </div>
      <div style={{ padding: "0 16px 16px" }}><button type="button" disabled style={{ width: "100%", padding: "11px 14px", border: 0, borderRadius: 10, background: "#1d5547", color: "#a8c9be", fontWeight: 800, cursor: "not-allowed", opacity: .8 }}>WhatsApp segera hadir</button></div>
    </section>}
    <button type="button" onClick={() => setIsOpen(v => !v)} aria-expanded={isOpen} style={{ display: "flex", alignItems: "center", gap: 9, marginLeft: "auto", padding: "11px 14px", border: "1px solid #43e2ad", borderRadius: 999, background: "#28d99d", color: "#071711", boxShadow: "0 8px 28px rgba(0,0,0,.38)", fontWeight: 900, fontSize: 12, letterSpacing: ".04em", maxWidth: "100%", whiteSpace: "nowrap", cursor: "pointer" }}><span style={{ fontSize: 17 }}>☏</span> CHAT ADMIN</button>
  </div>;
}

function OwnerDashboard({ role, displayName, email, onSignOut }) {
  const ownerItems = [
    ["overview", "Ringkasan", "▦"], ["participants", "Peserta", "♙"], ["sessions", "Kontrol Sesi", "◷"],
    ["payments", "Pembayaran", "↗"], ["whatsapp", "Link WhatsApp", "☏"], ["admins", "Manajemen Admin", "♧"],
    ["wallet", "Saldo & Transaksi", "▤"], ["promo", "Promo Member", "✦"], ["shop", "SWEBE Shop", "◇"],
    ["offline", "Tour Offline", "⚑"], ["settings", "Pengaturan Website", "⚙"], ["audit", "Audit Aktivitas", "≡"]
  ];
  const adminKeys = new Set(["overview","participants","sessions","payments","whatsapp"]);
  const items = role === "owner" ? ownerItems : ownerItems.filter(([key]) => adminKeys.has(key));
  const [active, setActive] = useState("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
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
        <div className="owner-page-heading"><div><div className="eyebrow">PANEL PENGELOLA · {role === "owner" ? "OWNER" : "ADMIN"}</div><h1>{active === "overview" ? "Dashboard Overview" : activeLabel}</h1><p>{active === "overview" ? "Pantau aktivitas dan performa FT SWEBE dari satu tempat." : "Kelola " + activeLabel.toLowerCase() + " FT SWEBE melalui panel pengelola."}</p></div><div className="owner-date"><small>HARI INI</small><b>{today}</b></div></div>
        {active === "overview" ? <>
          <div className="owner-welcome"><div><span>WELCOME BACK</span><h2>{displayName || "Pengelola"} 👋</h2><p>Berikut ringkasan operasional FT SWEBE. Statistik akan tampil otomatis setelah modul database diaktifkan.</p></div><div className="owner-welcome-mark">FT<span>SWEBE</span></div></div>
          <div className="owner-section-title"><div><h2>Ringkasan utama</h2><p>Statistik operasional turnamen</p></div><span className="owner-data-tag">MENUNGGU INTEGRASI DATA</span></div>
          <div className="owner-stat-grid">
            <article className="owner-stat-card"><span className="owner-stat-icon green">♙</span><small>TOTAL PESERTA</small><b>—</b><em>Data belum terhubung</em></article>
            <article className="owner-stat-card"><span className="owner-stat-icon blue">◷</span><small>SESI AKTIF</small><b>—</b><em>Data belum terhubung</em></article>
            <article className="owner-stat-card"><span className="owner-stat-icon purple">↗</span><small>PEMBAYARAN</small><b>—</b><em>Data belum terhubung</em></article>
            <article className="owner-stat-card"><span className="owner-stat-icon gold">Rp</span><small>TOTAL PEMASUKAN</small><b>—</b><em>Data belum terhubung</em></article>
          </div>
          <div className="owner-overview-grid">
            <section className="owner-panel"><div className="owner-panel-heading"><div><h3>Aktivitas terbaru</h3><p>Catatan kegiatan sistem</p></div><span>LIVE</span></div><div className="owner-empty"><span>▤</span><b>Belum ada aktivitas untuk ditampilkan</b><p>Aktivitas pendaftaran, pembayaran, dan perubahan sesi akan muncul di sini.</p></div></section>
            <section className="owner-panel"><div className="owner-panel-heading"><div><h3>Akses cepat</h3><p>Menu yang sering digunakan</p></div></div><div className="owner-quick-list">{items.filter(([key]) => ["participants","sessions","payments","admins"].includes(key)).map(([key,label,icon]) => <button key={key} onClick={() => setActive(key)}><span>{icon}</span><b>{label}</b><i>↗</i></button>)}</div></section>
          </div>
          <div className="owner-bottom-note"><span>ⓘ</span><p><b>Informasi:</b> Angka statistik belum diisi dengan data contoh. Setelah integrasi database selesai, ringkasan peserta, sesi, pembayaran, dan pemasukan akan ditampilkan di sini.</p></div>
        </> : <section className="owner-panel owner-module-placeholder"><div className="owner-panel-heading"><div><h3>Modul {activeLabel}</h3><p>Area kerja {role === "owner" ? "Owner" : "Admin"}</p></div><span className="owner-data-tag">DALAM PENGEMBANGAN</span></div><div className="owner-empty"><span>{items.find(([key])=>key===active)?.[2]}</span><b>Modul {activeLabel} sedang disiapkan</b><p>Halaman ini akan dihubungkan ke database dengan pemeriksaan hak akses sesuai peran. Data belum ditampilkan sebelum fungsi backend siap.</p><button className="owner-back-button" onClick={() => setActive("overview")}>Kembali ke Ringkasan</button></div></section>}
        <footer className="owner-footer"><span>© {new Date().getFullYear()} FT SWEBE · CONTROL CENTER</span><span>SECURE ADMIN WORKSPACE</span></footer>
      </div>
    </main>
  </div>;
}

export default function App() {
  const [modal, setModal] = useState("");
  const [activePanel, setActivePanel] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [staffAccount, setStaffAccount] = useState(null);
  const openPanel = (panel) => setActivePanel(panel);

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
        }
      } catch { /* Keep the public page available if role verification is unavailable. */ }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);
  const saveNewPassword = async (e) => {
    e.preventDefault(); setRecoveryMessage("");
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setRecoveryMessage(error ? error.message : "Password Owner berhasil diperbarui. Silakan masuk kembali.");
    if (!error) { setRecoveryMode(false); setNewPassword(""); await supabase.auth.signOut(); }
  };
  // Saat halaman pertama kali dibuka atau di-refresh, arahkan langsung ke pilihan sesi FT 5K.
  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    const goToSessions = () => {
      document.getElementById("jadwal")?.scrollIntoView({ behavior: "auto", block: "start" });
    };
    window.scrollTo(0, 0);
    requestAnimationFrame(goToSessions);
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
    <Header onLogin={() => setModal("login")} onNavigate={openPanel} />
    <main>
      <section className="hero"><div className="container hero-grid">
        <div><div className="eyebrow"><span className="pulse" /> FAST TOUR FREE FIRE · POWERED BY KFF BOYOLALI</div><h1>MAIN SERIUS.<br/><span>MENANG BARENG.</span></h1><p className="hero-copy">Tempatnya latihan dan adu strategi. Daftarkan tim kamu di FT SWEBE, pilih sesi, dan siap bertanding.</p><div className="hero-actions"><a className="btn btn-primary" href="#jadwal">Lihat Jadwal <span>↗</span></a><button className="btn btn-outline" onClick={() => setModal("login")}>Masuk Member</button></div><div className="hero-stats"><div><b>Rp5K</b><span>Per tim</span></div><div><b>12</b><span>Slot per sesi</span></div><div><b>11</b><span>Sesi harian</span></div></div></div>
        <div className="hero-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-emblem"><span>FT</span><b>SWEBE</b><small>FAST TOUR ARENA</small></div><div className="floating-tag tag-top">⚡ FAST TOUR 5K</div><div className="floating-tag tag-bottom">✦ PLAY • FIGHT • WIN</div></div>
      </div></section>
      <section className="schedule section" id="jadwal"><div className="container"><div className="section-heading"><div><div className="eyebrow">SESI HARIAN · FT 5K</div><h2>Pilih <span>sesimu.</span></h2><p className="muted">Pilih waktu bertanding yang tersedia. Setiap sesi dibatasi maksimal 12 tim.</p></div><div className="live-time"><span className="pulse" /> WAKTU WIB <b>{clock}</b><small>{operationalDate}</small></div></div>
        <div className="schedule-meta"><span><i className="pulse" /> PENDAFTARAN FT 5K</span><b>Rp5.000 <small>/ tim</small></b><span className="schedule-limit">MAKS. 12 TIM / SESI</span></div><div className="session-grid">{sessions.map(s => <SessionCard key={s[0]} session={s} />)}</div><p className="demo-note">Informasi slot pada tampilan ini masih berupa contoh. Jumlah peserta dan status sesi akan tersambung ke database saat integrasi Supabase selesai.</p>
      </div></section>
      {activePanel === "offline" && <section className="portal-extra section" id="offline"><div className="container portal-extra-card"><div><div className="eyebrow">EVENT KOMUNITAS</div><h2>INFO OFFLINE <span>BYL</span></h2><p className="muted">Informasi turnamen offline, jadwal event, poster, dan pendaftaran akan tersedia di sini.</p></div><span className="portal-extra-tag">SEGERA HADIR</span></div></section>}
      {activePanel === "shop" && <section className="portal-extra section" id="shop"><div className="container portal-extra-card"><div><div className="eyebrow">MERCHANDISE & KEBUTUHAN GAMING</div><h2>SWEBE <span>SHOP</span></h2><p className="muted">Katalog produk dan merchandise SWEBE akan ditampilkan di sini.</p></div><span className="portal-extra-tag">SEGERA HADIR</span></div></section>}
      <section className="benefits section" id="tentang"><div className="container benefit-grid"><div><div className="eyebrow">TENTANG SWEBE</div><h2>Tempat tumbuhnya<br/><span>komunitas.</span></h2><p className="muted">FT SWEBE adalah wadah Fast Tour Free Fire untuk latihan, adu strategi, dan membangun semangat kompetitif bersama komunitas.</p></div><div className="benefit-card"><b>01 / MUDAH DAFTAR</b><h3>Guest & Member</h3><p>Ikut turnamen tanpa wajib membuat akun, atau buat akun Member untuk menikmati fitur tambahan.</p></div><div className="benefit-card"><b>02 / SLOT TERJAGA</b><h3>12 Tim per Sesi</h3><p>Informasi kapasitas sesi akan diperbarui dari database saat sistem sudah terhubung.</p></div><div className="benefit-card"><b>03 / MEMBER REWARD</b><h3>10x + 1 Gratis</h3><p>Setiap 10 pendaftaran berbayar yang memenuhi syarat, Member memperoleh 1 tiket FT 5K gratis.</p></div></div></section>
      {activePanel === "komunitas" && <section className="community section" id="komunitas"><div className="container community-box"><div><div className="eyebrow">GABUNG KOMUNITAS</div><h2>Join <span>Group WA.</span></h2><p className="muted">Ikuti informasi turnamen dan komunitas Free Fire Boyolali.</p></div><div className="community-links"><span>Grup Free Fire Boyolali</span><span>Grup FT by SWEBE</span><span>Saluran WA FT SWEBE</span></div></div></section>}
    </main>
    <footer><div className="container footer-row"><Brand /><span>© {new Date().getFullYear()} SWEBE PORTAL · Powered by KFF Boyolali.</span><button className="footer-admin" onClick={() => setModal("dashboard")}>Panel Pengelola</button></div></footer>
    {modal === "login" && <LoginModal onClose={() => setModal("")} onAuthenticated={(account) => { setStaffAccount(account); setModal("dashboard"); }} />}
    {recoveryMode && <div className="modal-backdrop"><section className="modal"><div className="eyebrow">PEMULIHAN AKUN</div><h2>Buat password baru</h2><p className="muted">Masukkan password baru untuk akun Owner.</p><form onSubmit={saveNewPassword}><label>Password baru<input type="password" minLength={8} value={newPassword} onChange={e => setNewPassword(e.target.value)} required /></label><button className="btn btn-primary btn-wide">Simpan password baru</button></form>{recoveryMessage && <p className="form-note">{recoveryMessage}</p>}</section></div> }
    <AdminChatWidget />
  </div>;
}