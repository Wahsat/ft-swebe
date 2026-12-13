package site.swebe.management

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale

private val ModuleNavy get() = SwebePalette.background
private val ModulePanel get() = SwebePalette.surface
private val ModulePurple get() = SwebePalette.purple
private val ModuleBlue get() = SwebePalette.blue
private val ModuleWhite get() = SwebePalette.text
private val ModuleMuted get() = SwebePalette.muted
private val ModuleGreen get() = SwebePalette.green
private val ModuleRed get() = SwebePalette.red

@Composable
fun ManagementModuleScreen(
    session: StaffSession,
    title: String,
    subtitle: String,
    icon: String,
    back: () -> Unit,
    modifier: Modifier = Modifier
) {
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var payload by remember { mutableStateOf(JSONObject()) }
    var notice by remember { mutableStateOf<String?>(null) }
    var refreshKey by remember { mutableIntStateOf(0) }
    var realtimeConnected by remember { mutableStateOf(false) }

    val endpoint = when (title) {
        "Pengaturan Website" -> "/api/owner/website-settings"
        "Manajemen Member" -> "/api/owner/members"
        "FT 5K / Tour Online" -> "/api/owner/sessions"
        "Tour Offline" -> "/api/owner/offline/events"
        "SWEBE PAY" -> "/api/owner/payments"
        "Laporan & Analitik", "Notifikasi" -> "/api/owner/overview"
        "Admin & Hak Akses" -> "/api/owner/admins"
        else -> null
    }

    fun refresh() {
        if (endpoint == null) return
        loading = true
        error = null
        scope.launch {
            val result = runCatching {
                withContext(Dispatchers.IO) { ManagementApi.get(session.accessToken, endpoint) }
            }
            result.onSuccess { payload = it }
            result.onFailure { error = it.message ?: "Gagal mengambil data dari server." }
            loading = false
        }
    }

    LaunchedEffect(title, session.accessToken, refreshKey) { refresh() }

    DisposableEffect(title, session.accessToken) {
        val subscription = SwebeRealtime.subscribe(
            session.accessToken,
            onUpdate = { table, _ ->
                val relevant = when (title) {
                    "FT 5K / Tour Online" -> table in setOf("sessions", "registrations", "payments", "payment_transactions")
                    "Tour Offline" -> table.startsWith("offline_")
                    "SWEBE PAY" -> table in setOf("payments", "payment_transactions", "offline_payments", "offline_payment_installments")
                    "Dashboard", "Laporan & Analitik", "Notifikasi" -> true
                    else -> true
                }
                if (relevant) scope.launch { refresh() }
            },
            onConnection = { connected -> realtimeConnected = connected }
        )
        onDispose { subscription.close() }
    }

    // Polling fallback: refresh every 30 seconds even when realtime is connected.
    LaunchedEffect(title, session.accessToken) {
        while (isActive) {
            delay(30_000)
            if (!realtimeConnected) refresh()
        }
    }

    Column(modifier.fillMaxSize().background(ModuleNavy).padding(16.dp)) {
        Text("‹  Kembali", color = ModuleBlue, fontSize = 14.sp, modifier = Modifier.clickable(onClick = back))
        Spacer(Modifier.height(16.dp))
        Text(icon, color = ModulePurple, fontSize = 30.sp)
        Text(title, color = ModuleWhite, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text(subtitle, color = ModuleMuted, fontSize = 11.sp)
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { refreshKey++ }, enabled = !loading && endpoint != null, colors = ButtonDefaults.buttonColors(containerColor = ModulePurple)) {
                Text(if (loading) "Memuat…" else "Muat ulang")
            }
            if (endpoint != null) Text(if (realtimeConnected) "● Realtime aktif" else "● Sinkronisasi cadangan", color = if (realtimeConnected) ModuleGreen else ModuleMuted, fontSize = 10.sp)
        }
        if (notice != null) {
            Spacer(Modifier.height(8.dp))
            Text(notice!!, color = ModuleGreen, fontSize = 12.sp)
        }
        if (error != null) {
            Spacer(Modifier.height(8.dp))
            Text(error!!, color = ModuleRed, fontSize = 12.sp)
        }
        if (loading) {
            Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = ModuleBlue)
            }
        } else {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when (title) {
                    "Pengaturan Website" -> WebsiteSettingsContent(session, payload, onSaved = { notice = it; refreshKey++ })
                    "Manajemen Member" -> MemberContent(session, payload, onChanged = { notice = it; refreshKey++ })
                    "Admin & Hak Akses" -> AdminContent(session, payload, onChanged = { notice = it; refreshKey++ })
                    "FT 5K / Tour Online" -> SessionContent(session, payload, onChanged = { notice = it; refreshKey++ })
                    "Tour Offline" -> OfflineContent(session, payload, onChanged = { notice = it; refreshKey++ })
                    "SWEBE PAY" -> PaymentContent(session, payload, onChanged = { notice = it; refreshKey++ })
                    "Laporan & Analitik" -> OverviewContent(payload)
                    "Notifikasi" -> ActivityContent(payload)
                    "PAY Bridge" -> PlaceholderContent(
                        "PAY Bridge belum dapat diaktifkan melalui aplikasi.",
                        "Backend saat ini belum menyediakan endpoint pairing, autentikasi perangkat, atau penerimaan observasi Bridge untuk aplikasi Android. Saya tidak akan menghubungkannya ke tabel secara langsung atau menganggap notifikasi sebagai bukti pembayaran."
                    )
                    "Pembaruan Aplikasi" -> PlaceholderContent(
                        "Pembaruan aplikasi",
                        "Pemeriksaan versi dan pemasangan APK bertanda tangan permanen belum diaktifkan. APK debug tidak boleh dipakai sebagai jalur update produksi."
                    )
                    else -> PlaceholderContent("Modul belum tersedia", "Endpoint modul belum dikonfigurasi.")
                }
            }
        }
    }
}

@Composable
private fun WebsiteSettingsContent(session: StaffSession, data: JSONObject, onSaved: (String) -> Unit) {
    val config = data.optJSONObject("config") ?: JSONObject()
    var brandName by remember(data) { mutableStateOf(config.optString("brandName", "SWEBE PORTAL")) }
    var announcementEnabled by remember(data) { mutableStateOf(config.optBoolean("announcementEnabled")) }
    var announcementTitle by remember(data) { mutableStateOf(config.optString("announcementTitle")) }
    var announcementText by remember(data) { mutableStateOf(config.optString("announcementText")) }
    var showOffline by remember(data) { mutableStateOf(config.optBoolean("showOffline", true)) }
    var showScrim by remember(data) { mutableStateOf(config.optBoolean("showScrim", true)) }
    var showCommunity by remember(data) { mutableStateOf(config.optBoolean("showCommunity", true)) }
    var showShop by remember(data) { mutableStateOf(config.optBoolean("showShop", true)) }
    var showAbout by remember(data) { mutableStateOf(config.optBoolean("showAbout", true)) }
    var communityUrl by remember(data) { mutableStateOf(config.optString("communityBoyolaliUrl")) }
    var scrimUrl by remember(data) { mutableStateOf(config.optString("scrimGroupUrl")) }
    var channelUrl by remember(data) { mutableStateOf(config.optString("channelUrl")) }
    var adminUrl by remember(data) { mutableStateOf(config.optString("adminChatUrl")) }
    var seoTitle by remember(data) { mutableStateOf(config.optString("seoTitle")) }
    var seoDescription by remember(data) { mutableStateOf(config.optString("seoDescription")) }
    var footerText by remember(data) { mutableStateOf(config.optString("footerText")) }
    var maintenanceEnabled by remember(data) { mutableStateOf(config.optBoolean("maintenanceEnabled")) }
    var maintenanceMessage by remember(data) { mutableStateOf(config.optString("maintenanceMessage")) }
    var saving by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    @Composable fun section(title: String, description: String? = null) {
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, color = ModuleWhite, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            if (description != null) Text(description, color = ModuleMuted, fontSize = 11.sp)
        }
    }
    @Composable fun fieldLabel(label: String, value: String, onValue: (String) -> Unit, singleLine: Boolean = true) {
        OutlinedTextField(
            value = value, onValueChange = onValue, modifier = Modifier.fillMaxWidth(),
            label = { Text(label) }, singleLine = singleLine,
            minLines = if (singleLine) 1 else 3,
            textStyle = androidx.compose.ui.text.TextStyle(color = ModuleWhite, fontSize = 13.sp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedTextColor = ModuleWhite, unfocusedTextColor = ModuleWhite,
                focusedBorderColor = ModulePurple, unfocusedBorderColor = SwebePalette.border,
                focusedLabelColor = ModulePurple, unfocusedLabelColor = ModuleMuted,
                cursorColor = ModulePurple
            )
        )
    }
    @Composable fun toggle(label: String, checked: Boolean, onChecked: (Boolean) -> Unit, detail: String? = null) {
        Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(label, color = ModuleWhite, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                if (detail != null) Text(detail, color = ModuleMuted, fontSize = 10.sp)
            }
            Switch(checked = checked, onCheckedChange = onChecked)
        }
    }

    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                section("Identitas website", "Atur nama brand yang tampil pada portal SWEBE.")
                fieldLabel("Nama brand", brandName, { brandName = it })
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                section("Pengumuman / banner", "Informasi penting yang ingin ditampilkan kepada pengunjung.")
                toggle("Aktifkan pengumuman", announcementEnabled, { announcementEnabled = it })
                fieldLabel("Judul pengumuman", announcementTitle, { announcementTitle = it })
                fieldLabel("Isi pengumuman", announcementText, { announcementText = it }, false)
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                section("Tampilan menu website", "Pilih menu yang ingin ditampilkan pada halaman utama.")
                toggle("Info Tour Offline", showOffline, { showOffline = it })
                toggle("Scrim / Tour Online", showScrim, { showScrim = it })
                toggle("Komunitas", showCommunity, { showCommunity = it })
                toggle("Swebe Shop", showShop, { showShop = it })
                toggle("Tentang SWEBE", showAbout, { showAbout = it })
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                section("Tautan komunitas", "Gunakan tautan HTTPS yang masih aktif.")
                fieldLabel("Grup komunitas Boyolali", communityUrl, { communityUrl = it })
                fieldLabel("Grup scrim", scrimUrl, { scrimUrl = it })
                fieldLabel("Channel informasi", channelUrl, { channelUrl = it })
                fieldLabel("Chat admin", adminUrl, { adminUrl = it })
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                section("SEO dan footer", "Informasi untuk mesin pencari dan bagian bawah website.")
                fieldLabel("Judul SEO", seoTitle, { seoTitle = it })
                fieldLabel("Deskripsi SEO", seoDescription, { seoDescription = it }, false)
                fieldLabel("Teks footer", footerText, { footerText = it })
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                section("Mode pemeliharaan", "Gunakan saat website sedang diperbaiki. Pastikan dinonaktifkan setelah selesai.")
                toggle("Aktifkan maintenance", maintenanceEnabled, { maintenanceEnabled = it })
                fieldLabel("Pesan maintenance", maintenanceMessage, { maintenanceMessage = it }, false)
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                section("Reset konfigurasi", "Mengembalikan pengaturan portal ke nilai awal. Tidak menghapus event, member, transaksi, atau akun.")
                OutlinedButton(
                    enabled = !saving,
                    onClick = {
                        saving = true
                        val defaults = JSONObject()
                            .put("brandName", "SWEBE PORTAL")
                            .put("announcementEnabled", false).put("announcementTitle", "").put("announcementText", "")
                            .put("showOffline", true).put("showScrim", true).put("showCommunity", true).put("showShop", false).put("showAbout", true)
                            .put("communityBoyolaliUrl", "").put("scrimGroupUrl", "").put("channelUrl", "").put("adminChatUrl", "")
                            .put("seoTitle", "SWEBE PORTAL | Free Fire Community").put("seoDescription", "Portal informasi turnamen dan komunitas Free Fire.")
                            .put("footerText", "© SWEBE PORTAL - Powered by KFF Boyolali.")
                            .put("maintenanceEnabled", false).put("maintenanceMessage", "Website sedang dalam pemeliharaan. Silakan kembali beberapa saat lagi.")
                        scope.launch {
                            val result = runCatching { withContext(Dispatchers.IO) { ManagementApi.put(session.accessToken, "/api/owner/website-settings/config", defaults) } }
                            saving = false
                            if (result.isSuccess) onSaved("Konfigurasi portal dikembalikan ke nilai awal. Muat ulang untuk melihat hasilnya.")
                            else onSaved(result.exceptionOrNull()?.message ?: "Reset konfigurasi gagal.")
                        }
                    }, modifier = Modifier.fillMaxWidth()
                ) { Text("Pulihkan pengaturan default", color = ModuleRed) }
            }
        }
        item {
            Button(
                enabled = !saving && brandName.isNotBlank(),
                onClick = {
                    val configJson = JSONObject()
                        .put("brandName", brandName.trim())
                        .put("announcementEnabled", announcementEnabled)
                        .put("announcementTitle", announcementTitle)
                        .put("announcementText", announcementText)
                        .put("showOffline", showOffline).put("showScrim", showScrim)
                        .put("showCommunity", showCommunity).put("showShop", showShop).put("showAbout", showAbout)
                        .put("communityBoyolaliUrl", communityUrl.trim()).put("scrimGroupUrl", scrimUrl.trim())
                        .put("channelUrl", channelUrl.trim()).put("adminChatUrl", adminUrl.trim())
                        .put("seoTitle", seoTitle).put("seoDescription", seoDescription).put("footerText", footerText)
                        .put("maintenanceEnabled", maintenanceEnabled).put("maintenanceMessage", maintenanceMessage)
                    saving = true
                    scope.launch {
                        val result = runCatching { withContext(Dispatchers.IO) {
                            ManagementApi.put(session.accessToken, "/api/owner/website-settings/config", configJson)
                        } }
                        saving = false
                        onSaved(result.fold({ "Pengaturan website berhasil disimpan." }, { it.message ?: "Gagal menyimpan pengaturan." }))
                    }
                },
                modifier = Modifier.fillMaxWidth().height(50.dp),
                colors = ButtonDefaults.buttonColors(containerColor = ModulePurple)
            ) { Text(if (saving) "Menyimpan pengaturan…" else "Simpan pengaturan website") }
        }
    }
}

@Composable
private fun MemberContent(session: StaffSession, data: JSONObject, onChanged: (String) -> Unit) {
    val rows = remember(data) { data.optJSONArray("members") ?: JSONArray() }
    val scope = rememberCoroutineScope()
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
        item { Text("Daftar Member: ${rows.length()}", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(rows.length()) { index ->
            val member = rows.optJSONObject(index) ?: JSONObject()
            val id = member.optString("id")
            val email = member.optString("email")
            val active = member.isNull("bannedUntil") || member.optString("bannedUntil").isBlank()
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(14.dp)).padding(12.dp)) {
                Text(member.optString("fullName").ifBlank { "Member" }, color = ModuleWhite, fontWeight = FontWeight.Bold)
                Text(email, color = ModuleMuted, fontSize = 11.sp)
                Text(if (active) "Aktif" else "Dinonaktifkan", color = if (active) ModuleGreen else ModuleRed, fontSize = 10.sp)
                TextButton(onClick = {
                    scope.launch {
                        val result = runCatching { withContext(Dispatchers.IO) {
                            ManagementApi.post(session.accessToken, "/api/owner/members/reset-password", JSONObject().put("email", email))
                        } }
                        onChanged(result.fold({ "Permintaan reset password dikirim jika email terdaftar." }, { it.message ?: "Gagal mengirim reset password." }))
                    }
                }) { Text("Kirim reset password", color = ModuleBlue, fontSize = 10.sp) }
                TextButton(onClick = {
                    scope.launch {
                        val result = runCatching { withContext(Dispatchers.IO) { ManagementApi.patch(session.accessToken, "/api/owner/members", JSONObject().put("userId", id).put("isActive", !active)) } }
                        onChanged(result.fold({ "Status member diperbarui." }, { it.message ?: "Gagal mengubah status member." }))
                    }
                }) { Text(if (active) "Nonaktifkan member" else "Aktifkan member", color = ModuleBlue) }
            }
        }
        if (rows.length() == 0) item { Text("Belum ada data member atau akun tidak memiliki izin.", color = ModuleMuted, fontSize = 12.sp) }
    }
}

@Composable
private fun AdminContent(session: StaffSession, data: JSONObject, onChanged: (String) -> Unit) {
    val rows = remember(data) { data.optJSONArray("admins") ?: JSONArray() }
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var creating by remember { mutableStateOf(false) }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
        item {
            Text("Tambah Admin", color = ModuleWhite, fontWeight = FontWeight.Bold)
            OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth(), label = { Text("Nama admin") }, singleLine = true)
            OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text("Email admin") }, singleLine = true)
            OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Password sementara (min. 8 karakter)") }, singleLine = true)
            Button(enabled = !creating && name.isNotBlank() && email.isNotBlank() && password.length >= 8, onClick = {
                creating = true
                scope.launch {
                    val result = runCatching { withContext(Dispatchers.IO) { ManagementApi.post(session.accessToken, "/api/owner/admins", JSONObject().put("displayName", name).put("email", email).put("password", password)) } }
                    creating = false
                    if (result.isSuccess) { name = ""; email = ""; password = "" }
                    onChanged(result.fold({ "Admin berhasil dibuat." }, { it.message ?: "Gagal membuat admin." }))
                }
            }, colors = ButtonDefaults.buttonColors(containerColor = ModulePurple)) { Text(if (creating) "Membuat…" else "Buat Admin") }
        }
        item { Text("Daftar Admin", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(rows.length()) { index ->
            val admin = rows.optJSONObject(index) ?: JSONObject()
            val id = admin.optString("user_id")
            val active = admin.optBoolean("is_active")
            Row(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(admin.optString("display_name").ifBlank { "Admin" }, color = ModuleWhite, fontWeight = FontWeight.SemiBold)
                    Text(if (active) "Aktif" else "Nonaktif", color = if (active) ModuleGreen else ModuleRed, fontSize = 10.sp)
                }
                TextButton(onClick = {
                    scope.launch {
                        val result = runCatching { withContext(Dispatchers.IO) { ManagementApi.patch(session.accessToken, "/api/owner/admins", JSONObject().put("userId", id).put("isActive", !active)) } }
                        onChanged(result.fold({ "Status admin diperbarui." }, { it.message ?: "Gagal mengubah admin." }))
                    }
                }) { Text(if (active) "Nonaktifkan" else "Aktifkan", color = ModuleBlue) }
            }
        }
    }
}

@Composable
private fun SessionContent(session: StaffSession, data: JSONObject, onChanged: (String) -> Unit) {
    val rows = remember(data) { data.optJSONArray("sessions") ?: JSONArray() }
    val scope = rememberCoroutineScope()
    var waData by remember { mutableStateOf(JSONObject()) }
    var participantsData by remember { mutableStateOf(JSONObject()) }
    var waLoading by remember { mutableStateOf(true) }
    LaunchedEffect(session.accessToken, data) {
        waLoading = true
        val results = withContext(Dispatchers.IO) {
            val wa = runCatching { ManagementApi.get(session.accessToken, "/api/owner/whatsapp") }
            val participants = runCatching { ManagementApi.get(session.accessToken, "/api/owner/participants") }
            wa to participants
        }
        results.first.onSuccess { waData = it }
        results.second.onSuccess { participantsData = it }
        waLoading = false
    }
    val waRows = waData.optJSONArray("sessions") ?: JSONArray()
    val participants = participantsData.optJSONArray("participants") ?: JSONArray()
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
        item { Text("Sesi FT 5K hari operasional", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(rows.length()) { index ->
            val row = rows.optJSONObject(index) ?: JSONObject()
            val id = row.optString("id")
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                Text(row.optString("session_name"), color = ModuleWhite, fontWeight = FontWeight.Bold)
                Text("${row.optString("operational_date")} • ${row.optString("starts_at")}", color = ModuleMuted, fontSize = 11.sp)
                Text("Status: ${row.optString("display_status")} • Slot tersedia: ${row.optString("available_slots")}", color = ModuleBlue, fontSize = 10.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("auto", "open", "closed").forEach { mode ->
                        TextButton(onClick = {
                            scope.launch {
                                val result = runCatching { withContext(Dispatchers.IO) {
                                    ManagementApi.post(session.accessToken, "/api/owner/session-mode", JSONObject().put("sessionId", id).put("mode", mode))
                                } }
                                onChanged(result.fold({ "Mode sesi diubah ke $mode." }, { it.message ?: "Gagal mengubah mode sesi." }))
                            }
                        }) { Text(mode.uppercase(), color = ModuleBlue, fontSize = 10.sp) }
                    }
                }
            }
        }
        item { Text("Peserta FT 5K: ${participants.length()}", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(participants.length()) { index ->
            val row = participants.optJSONObject(index) ?: JSONObject()
            val team = row.optJSONObject("team") ?: JSONObject()
            val session = row.optJSONObject("session") ?: JSONObject()
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                Text(team.optString("team_name").ifBlank { row.optString("registration_code") }, color = ModuleWhite, fontWeight = FontWeight.Bold)
                Text("Kapten: ${team.optString("captain_name")} • WA: ${team.optString("whatsapp")}", color = ModuleMuted, fontSize = 10.sp)
                Text("${session.optString("session_name")} • ${row.optString("status")} • Rp ${row.optString("fee_amount")}", color = ModuleBlue, fontSize = 10.sp)
            }
        }
        item { Text(if (waLoading) "Memuat link grup WhatsApp…" else "Pengaturan link WhatsApp", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(waRows.length()) { index ->
            val row = waRows.optJSONObject(index) ?: JSONObject()
            val id = row.optString("id")
            var link by remember(id, row.optString("whatsapp_group_url")) { mutableStateOf(row.optString("whatsapp_group_url")) }
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                Text(row.optString("session_name"), color = ModuleWhite, fontWeight = FontWeight.SemiBold)
                OutlinedTextField(link, { link = it }, Modifier.fillMaxWidth(), label = { Text("Link grup WhatsApp") }, singleLine = true)
                Button(onClick = {
                    scope.launch {
                        val result = runCatching { withContext(Dispatchers.IO) { ManagementApi.put(session.accessToken, "/api/owner/whatsapp", JSONObject().put("sessionId", id).put("link", link)) } }
                        onChanged(result.fold({ "Link WhatsApp berhasil disimpan." }, { it.message ?: "Gagal menyimpan link." }))
                    }
                }, colors = ButtonDefaults.buttonColors(containerColor = ModulePurple)) { Text("Simpan link") }
            }
        }
        if (rows.length() == 0) item { Text("Tidak ada sesi untuk tanggal operasional saat ini.", color = ModuleMuted, fontSize = 12.sp) }
    }
}

@Composable
private fun OfflineContent(session: StaffSession, data: JSONObject, onChanged: (String) -> Unit) {
    val context = LocalContext.current
    val events = remember(data) { data.optJSONArray("events") ?: JSONArray() }
    var registrationsData by remember { mutableStateOf(JSONObject()) }
    var paymentsData by remember { mutableStateOf(JSONObject()) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(session.accessToken, data) {
        val result = withContext(Dispatchers.IO) {
            runCatching { ManagementApi.get(session.accessToken, "/api/owner/offline/registrations") } to
                runCatching { ManagementApi.get(session.accessToken, "/api/owner/offline/payments") }
        }
        result.first.onSuccess { registrationsData = it }
        result.second.onSuccess { paymentsData = it }
    }

    var editingId by remember { mutableStateOf<String?>(null) }
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var date by remember { mutableStateOf("") }
    var location by remember { mutableStateOf("") }
    var fee by remember { mutableStateOf("30000") }
    var posterUrl by remember { mutableStateOf("") }
    var posterName by remember { mutableStateOf("") }
    var brEnabled by remember { mutableStateOf(true) }
    var brSlots by remember { mutableStateOf("12") }
    var brGroup by remember { mutableStateOf("") }
    var includeCs by remember { mutableStateOf(false) }
    var csSlots by remember { mutableStateOf("12") }
    var csGroup by remember { mutableStateOf("") }
    var csMulti by remember { mutableStateOf(false) }
    var csMaxPerTeam by remember { mutableStateOf("2") }
    var allowDp by remember { mutableStateOf(false) }
    var showSlotCounts by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var uploadBusy by remember { mutableStateOf(false) }
    var selectedEventStatus by remember { mutableStateOf("draft") }
    var eventListTab by remember { mutableStateOf("running") }
    var selectedEventId by remember { mutableStateOf("") }
    var participantMode by remember { mutableStateOf("ALL") }
    var participantStatus by remember { mutableStateOf("ALL") }
    var participantSearch by remember { mutableStateOf("") }
    var confirmingPaymentId by remember { mutableStateOf<String?>(null) }

    val posterPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) scope.launch {
            uploadBusy = true
            val result = runCatching {
                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                require(mime in setOf("image/jpeg", "image/png", "image/webp")) { "Pilih poster JPG, PNG, atau WEBP." }
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    ?: throw IllegalStateException("File poster tidak dapat dibaca.")
                require(bytes.size in 1..(5 * 1024 * 1024)) { "Ukuran poster maksimal 5 MB." }
                withContext(Dispatchers.IO) { ManagementApi.uploadBytes(session.accessToken, "/api/owner/offline/poster", bytes, mime) }
            }
            uploadBusy = false
            result.onSuccess {
                posterUrl = it.optString("url")
                posterName = "Poster berhasil diunggah"
            }.onFailure { onChanged(it.message ?: "Upload poster gagal.") }
        }
    }

    fun clearForm() {
        editingId = null; title = ""; description = ""; date = ""; location = ""; fee = "30000"
        posterUrl = ""; posterName = ""; brEnabled = true; brSlots = "12"; brGroup = ""
        includeCs = false; csSlots = "12"; csGroup = ""; csMulti = false; csMaxPerTeam = "2"
        allowDp = false; showSlotCounts = true; selectedEventStatus = "draft"
    }
    fun loadEvent(event: JSONObject) {
        editingId = event.optString("id")
        title = event.optString("title", event.optString("event_name"))
        description = event.optString("description")
        date = event.optString("event_date").take(10)
        location = event.optString("location")
        fee = event.optString("registration_fee", "30000")
        posterUrl = event.optString("poster_url")
        posterName = if (posterUrl.isBlank()) "" else "Poster sudah terpasang"
        allowDp = event.optBoolean("allow_dp")
        showSlotCounts = event.optBoolean("show_slot_counts", true)
        selectedEventStatus = event.optString("status", "draft")
        val modes = event.optJSONArray("modes") ?: JSONArray()
        brEnabled = false; includeCs = false
        for (i in 0 until modes.length()) {
            val mode = modes.optJSONObject(i) ?: continue
            if (mode.optString("mode") == "BR") {
                brEnabled = true; brSlots = mode.optString("max_slots", "12"); brGroup = mode.optString("whatsapp_group_url")
            }
            if (mode.optString("mode") == "CS") {
                includeCs = true; csSlots = mode.optString("max_slots", "12")
                csGroup = mode.optString("whatsapp_group_url"); csMulti = mode.optBoolean("allow_multi_slot")
                csMaxPerTeam = mode.optString("max_slots_per_team", "2")
            }
        }
    }

    val todayDate = java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US).format(java.util.Date())
    val allEvents = (0 until events.length()).mapNotNull { events.optJSONObject(it) }
    val runningEvents = allEvents.filter { !it.optBoolean("is_archived") && it.optString("status") !in setOf("closed", "completed", "cancelled") && it.optString("event_date").take(10) >= todayDate }
    val closedEvents = allEvents.filter { !it.optBoolean("is_archived") && (it.optString("status") in setOf("closed", "completed", "cancelled") || it.optString("event_date").take(10) < todayDate) }
    val archivedEvents = allEvents.filter { it.optBoolean("is_archived") }
    val visibleEvents = when (eventListTab) { "closed" -> closedEvents; "archived" -> archivedEvents; else -> runningEvents }
    val allRows = registrationsData.optJSONArray("registrations") ?: JSONArray()
    val filteredRows = (0 until allRows.length()).mapNotNull { allRows.optJSONObject(it) }.filter { row ->
        val payment = row.optJSONObject("payment") ?: JSONObject()
        val pStatus = payment.optString("status", row.optString("status")).lowercase()
        val status = if (row.optDouble("paidAmount") > 0 && row.optDouble("remainingAmount") > 0) "dp" else if (pStatus == "paid" || row.optString("status") == "confirmed") "paid" else pStatus
        (selectedEventId.isBlank() || row.optString("event_id") == selectedEventId) &&
            (participantMode == "ALL" || row.optString("mode") == participantMode) &&
            (participantStatus == "ALL" || status == participantStatus.lowercase()) &&
            (row.optString("team_name") + " " + row.optString("captain_name") + " " + row.optString("registration_code")).contains(participantSearch, ignoreCase = true)
    }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxSize()) {
        item {
            Text("Event Tour Offline", color = ModuleWhite, fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text("${events.length()} event tersimpan • Kelola poster, mode, kuota, pembayaran, dan grup WA.", color = ModuleMuted, fontSize = 11.sp)
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
                FilterChip(selected = eventListTab == "running", onClick = { eventListTab = "running" }, label = { Text("Berjalan (${runningEvents.size})", fontSize = 10.sp) })
                FilterChip(selected = eventListTab == "closed", onClick = { eventListTab = "closed" }, label = { Text("Ditutup (${closedEvents.size})", fontSize = 10.sp) })
                FilterChip(selected = eventListTab == "archived", onClick = { eventListTab = "archived" }, label = { Text("Arsip (${archivedEvents.size})", fontSize = 10.sp) })
            }
        }
        if (visibleEvents.isEmpty()) item {
            Text("Belum ada turnamen pada kategori ini.", color = ModuleMuted, fontSize = 12.sp)
        }
        if (events.length() == 0) item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(14.dp)).padding(16.dp)) {
                Text("Belum ada event yang ditemukan", color = ModuleWhite, fontWeight = FontWeight.SemiBold)
                Text("Tarik ulang data. Jika tetap kosong, periksa API pengelolaan Tour Offline.", color = ModuleMuted, fontSize = 11.sp)
            }
        }
        items(visibleEvents.size) { index ->
            val event = visibleEvents[index]
            val id = event.optString("id")
            val status = event.optString("status", "draft")
            val modes = event.optJSONArray("modes") ?: JSONArray()
            val modeSummary = (0 until modes.length()).mapNotNull { modes.optJSONObject(it) }.joinToString(" • ") {
                "${it.optString("mode")}: ${it.optInt("registered_slots")}/${it.optInt("max_slots")} slot"
            }.ifBlank { "Mode belum dikonfigurasi" }
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(event.optString("title", event.optString("event_name", "Event tanpa nama")), color = ModuleWhite, fontWeight = FontWeight.Bold)
                Text(status.uppercase(), color = if (status == "open") ModuleGreen else ModuleMuted, fontSize = 10.sp)
                Text("Tanggal: ${event.optString("event_date")} • Lokasi: ${event.optString("location")}", color = ModuleMuted, fontSize = 11.sp)
                Text(modeSummary, color = ModuleBlue, fontSize = 11.sp)
                Text("Pendaftar: ${event.optInt("registration_count")} • Pendapatan: Rp ${NumberFormat.getNumberInstance(Locale("id", "ID")).format(event.optLong("paid_revenue"))}", color = ModuleGreen, fontSize = 10.sp)
                if (event.optString("poster_url").isNotBlank()) Text("Poster sudah terpasang", color = ModuleMuted, fontSize = 10.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = { loadEvent(event) }) { Text("Edit", color = ModuleBlue) }
                    if (status != "open") TextButton(onClick = {
                        scope.launch { val r = runCatching { withContext(Dispatchers.IO) { ManagementApi.patch(session.accessToken, "/api/owner/offline/events", JSONObject().put("id", id).put("status", "open")) } }; onChanged(r.fold({ "Event dibuka." }, { it.message ?: "Gagal membuka event." })) }
                    }) { Text("Buka", color = ModuleGreen) }
                    if (status != "closed") TextButton(onClick = {
                        scope.launch { val r = runCatching { withContext(Dispatchers.IO) { ManagementApi.patch(session.accessToken, "/api/owner/offline/events", JSONObject().put("id", id).put("status", "closed")) } }; onChanged(r.fold({ "Event ditutup." }, { it.message ?: "Gagal menutup event." })) }
                    }) { Text("Tutup", color = ModuleRed) }
                    TextButton(onClick = {
                        scope.launch { val r = runCatching { withContext(Dispatchers.IO) { ManagementApi.patch(session.accessToken, "/api/owner/offline/events", JSONObject().put("id", id).put("archived", true)) } }; onChanged(r.fold({ "Event diarsipkan." }, { it.message ?: "Gagal mengarsipkan." })) }
                    }) { Text("Arsip", color = ModuleMuted) }
                }
            }
        }
        item {
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Text(if (editingId == null) "Buat turnamen offline" else "Edit turnamen offline", color = ModuleWhite, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                if (editingId != null) TextButton(onClick = { clearForm() }) { Text("Batal edit") }
                OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), label = { Text("Nama turnamen *") }, singleLine = true)
                OutlinedTextField(description, { description = it }, Modifier.fillMaxWidth(), label = { Text("Deskripsi turnamen") }, minLines = 2)
                OutlinedTextField(date, { date = it }, Modifier.fillMaxWidth(), label = { Text("Tanggal (YYYY-MM-DD) *") }, singleLine = true)
                OutlinedTextField(location, { location = it }, Modifier.fillMaxWidth(), label = { Text("Lokasi / venue") }, singleLine = true)
                OutlinedTextField(fee, { fee = it.filter(Char::isDigit) }, Modifier.fillMaxWidth(), label = { Text("Biaya pendaftaran (Rp) *") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                OutlinedButton(onClick = { posterPicker.launch("image/*") }, enabled = !uploadBusy, modifier = Modifier.fillMaxWidth()) {
                    Text(if (uploadBusy) "Mengunggah poster…" else if (posterUrl.isNotBlank()) posterName.ifBlank { "Ganti poster turnamen" } else "Upload poster (JPG/PNG/WEBP, maks. 5 MB)")
                }
                if (posterUrl.isNotBlank()) Text("Poster terhubung ke event.", color = ModuleGreen, fontSize = 10.sp)
                Text("Mode turnamen", color = ModuleWhite, fontWeight = FontWeight.SemiBold)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Battle Royale (BR)", color = ModuleWhite, modifier = Modifier.weight(1f))
                    Switch(checked = brEnabled, onCheckedChange = { brEnabled = it })
                }
                if (brEnabled) {
                    OutlinedTextField(brSlots, { brSlots = it.filter(Char::isDigit) }, Modifier.fillMaxWidth(), label = { Text("Kuota slot BR") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                    OutlinedTextField(brGroup, { brGroup = it }, Modifier.fillMaxWidth(), label = { Text("Link grup WhatsApp BR") }, singleLine = true)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Clash Squad (CS)", color = ModuleWhite, modifier = Modifier.weight(1f))
                    Switch(checked = includeCs, onCheckedChange = { includeCs = it })
                }
                if (includeCs) {
                    OutlinedTextField(csSlots, { csSlots = it.filter(Char::isDigit) }, Modifier.fillMaxWidth(), label = { Text("Kuota slot CS") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                    OutlinedTextField(csGroup, { csGroup = it }, Modifier.fillMaxWidth(), label = { Text("Link grup WhatsApp CS") }, singleLine = true)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Izinkan multi-slot CS", color = ModuleWhite, modifier = Modifier.weight(1f))
                        Switch(checked = csMulti, onCheckedChange = { csMulti = it })
                    }
                    if (csMulti) OutlinedTextField(csMaxPerTeam, { csMaxPerTeam = it.filter(Char::isDigit) }, Modifier.fillMaxWidth(), label = { Text("Maksimal slot per tim CS") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                }
                Row(verticalAlignment = Alignment.CenterVertically) { Text("Izinkan pembayaran DP", color = ModuleWhite, modifier = Modifier.weight(1f)); Switch(checked = allowDp, onCheckedChange = { allowDp = it }) }
                Row(verticalAlignment = Alignment.CenterVertically) { Text("Tampilkan jumlah slot publik", color = ModuleWhite, modifier = Modifier.weight(1f)); Switch(checked = showSlotCounts, onCheckedChange = { showSlotCounts = it }) }
                if (editingId != null) {
                    Text("Status event: $selectedEventStatus", color = ModuleMuted, fontSize = 11.sp)
                }
                Button(
                    enabled = !saving && !uploadBusy && title.length >= 3 && date.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) &&
                        (fee.toLongOrNull() ?: 0L) > 0 && (brEnabled || includeCs) &&
                        (!brEnabled || (brSlots.toIntOrNull() ?: 0) > 0) &&
                        (!includeCs || ((csSlots.toIntOrNull() ?: 0) > 0 && (!csMulti || ((csMaxPerTeam.toIntOrNull() ?: 0) in 1..(csSlots.toIntOrNull() ?: 0))))),
                    onClick = {
                        saving = true
                        val modes = JSONArray()
                        if (brEnabled) modes.put(JSONObject().put("mode", "BR").put("maxSlots", brSlots.toInt()).put("allowMultiSlot", false).put("maxSlotsPerTeam", 1).put("whatsappGroupUrl", brGroup.trim()))
                        if (includeCs) modes.put(JSONObject().put("mode", "CS").put("maxSlots", csSlots.toInt()).put("allowMultiSlot", csMulti).put("maxSlotsPerTeam", if (csMulti) csMaxPerTeam.toInt() else 1).put("whatsappGroupUrl", csGroup.trim()))
                        val body = JSONObject().put("title", title.trim()).put("description", description.trim()).put("eventDate", date.trim())
                            .put("location", location.trim()).put("registrationFee", fee.toLong()).put("posterUrl", posterUrl)
                            .put("modes", modes).put("allowDp", allowDp).put("showSlotCounts", showSlotCounts)
                        if (editingId != null) body.put("id", editingId)
                        scope.launch {
                            val result = runCatching { withContext(Dispatchers.IO) {
                                if (editingId == null) ManagementApi.post(session.accessToken, "/api/owner/offline/events", body)
                                else ManagementApi.patch(session.accessToken, "/api/owner/offline/events", body)
                            } }
                            saving = false
                            if (result.isSuccess) clearForm()
                            onChanged(result.fold({ if (editingId == null) "Turnamen berhasil dibuat." else "Perubahan turnamen berhasil disimpan." }, { it.message ?: "Gagal menyimpan turnamen." }))
                        }
                    }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = ModulePurple)
                ) { Text(if (saving) "Menyimpan…" else if (editingId == null) "Buat turnamen" else "Simpan perubahan") }
            }
        }
        item {
            Text("Data peserta dan pembayaran per event", color = ModuleWhite, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                FilterChip(selected = selectedEventId.isBlank(), onClick = { selectedEventId = "" }, label = { Text("Semua event", fontSize = 10.sp) })
                visibleEvents.forEach { event ->
                    FilterChip(selected = selectedEventId == event.optString("id"), onClick = { selectedEventId = event.optString("id") }, label = { Text(event.optString("title").take(15), fontSize = 10.sp) })
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                listOf("ALL" to "Semua", "BR" to "BR", "CS" to "CS").forEach { (key, label) ->
                    FilterChip(selected = participantMode == key, onClick = { participantMode = key }, label = { Text(label, fontSize = 10.sp) })
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                listOf("ALL" to "Semua", "paid" to "Lunas", "dp" to "DP", "pending" to "Pending", "expired" to "Expired").forEach { (key, label) ->
                    FilterChip(selected = participantStatus == key, onClick = { participantStatus = key }, label = { Text(label, fontSize = 9.sp) })
                }
            }
            OutlinedTextField(participantSearch, { participantSearch = it }, Modifier.fillMaxWidth(), label = { Text("Cari tim, kapten, atau kode") }, singleLine = true)
            Text("Pendaftaran offline (${filteredRows.size})", color = ModuleMuted, fontSize = 11.sp)
        }
        items(filteredRows.size) { index ->
            val row = filteredRows[index]
            val payment = row.optJSONObject("payment") ?: JSONObject()
            val installments = row.optJSONArray("installments") ?: JSONArray()
            val pendingInstallments = (0 until installments.length()).mapNotNull { installments.optJSONObject(it) }
                .filter { it.optString("status").lowercase() == "pending" }
            val orderId = row.optString("order_id")
            val paymentStatus = payment.optString("status", row.optString("status", "belum ada")).lowercase()
            val canConfirmWholeOrder = session.role == "owner" && pendingInstallments.isEmpty() &&
                paymentStatus in setOf("pending", "expired") && orderId.isNotBlank()
            Column(
                Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(16.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(7.dp)
            ) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(row.optString("team_name").ifBlank { row.optString("registration_code") }, color = ModuleWhite, fontWeight = FontWeight.Bold, fontSize = 14.sp, modifier = Modifier.weight(1f))
                    Text(row.optString("mode"), color = ModuleBlue, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                }
                Text("Kapten: ${row.optString("captain_name").ifBlank { "—" }}", color = ModuleMuted, fontSize = 11.sp)
                Text("Kode: ${row.optString("registration_code").ifBlank { "—" }} • Status slot: ${row.optString("status")}", color = ModuleMuted, fontSize = 10.sp)
                Text(
                    "Pembayaran: ${row.optString("paymentLabel").ifBlank { paymentStatus.uppercase() }}",
                    color = if (row.optDouble("remainingAmount") <= 0) ModuleGreen else ModuleBlue,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Sudah dibayar: Rp ${row.optString("paidAmount", "0")}", color = ModuleMuted, fontSize = 10.sp)
                    Text("Sisa: Rp ${row.optString("remainingAmount", "0")}", color = ModuleRed, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                }
                if (session.role == "owner" && pendingInstallments.isNotEmpty()) {
                    pendingInstallments.forEach { installment ->
                        val installmentId = installment.optString("id")
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(Modifier.weight(1f)) {
                                Text("${installment.optString("installment_type").uppercase()} • Rp ${installment.optString("amount")}", color = ModuleMuted, fontSize = 10.sp)
                                Text("Menunggu konfirmasi", color = ModuleBlue, fontSize = 9.sp)
                            }
                            Button(
                                enabled = confirmingPaymentId == null,
                                onClick = {
                                    confirmingPaymentId = installmentId
                                    scope.launch {
                                        val result = runCatching {
                                            withContext(Dispatchers.IO) {
                                                ManagementApi.post(
                                                    session.accessToken,
                                                    "/api/owner/offline/payments/manual-confirm",
                                                    JSONObject().put("installmentId", installmentId)
                                                )
                                            }
                                        }
                                        confirmingPaymentId = null
                                        onChanged(result.fold(
                                            { "Pembayaran ${installment.optString("installment_type").uppercase()} berhasil dikonfirmasi." },
                                            { it.message ?: "Konfirmasi manual gagal." }
                                        ))
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = ModulePurple),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 7.dp)
                            ) {
                                Text(if (confirmingPaymentId == installmentId) "Memproses…" else "Konfirmasi", fontSize = 10.sp)
                            }
                        }
                    }
                } else if (canConfirmWholeOrder) {
                    Button(
                        enabled = confirmingPaymentId == null,
                        onClick = {
                            confirmingPaymentId = orderId
                            scope.launch {
                                val result = runCatching {
                                    withContext(Dispatchers.IO) {
                                        ManagementApi.post(
                                            session.accessToken,
                                            "/api/owner/offline/payments/manual-confirm",
                                            JSONObject().put("orderId", orderId)
                                        )
                                    }
                                }
                                confirmingPaymentId = null
                                onChanged(result.fold(
                                    { "Pembayaran berhasil dikonfirmasi manual." },
                                    { it.message ?: "Konfirmasi manual gagal." }
                                ))
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = ModulePurple),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(if (confirmingPaymentId == orderId) "Memproses konfirmasi…" else "Konfirmasi pembayaran manual")
                    }
                }
            }
        }
        item { Text("Pembayaran offline (${(paymentsData.optJSONArray("payments") ?: JSONArray()).length()})", color = ModuleWhite, fontWeight = FontWeight.Bold, fontSize = 15.sp) }
        items((paymentsData.optJSONArray("payments") ?: JSONArray()).length()) { index ->
            val row = (paymentsData.optJSONArray("payments") ?: JSONArray()).optJSONObject(index) ?: JSONObject()
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                Text("Invoice ${row.optString("invoice_code", row.optString("order_id"))}", color = ModuleWhite, fontWeight = FontWeight.Bold)
                Text("Rp ${row.optString("total_amount", row.optString("amount"))} • ${row.optString("status")}", color = ModuleMuted, fontSize = 10.sp)
            }
        }
    }
}

@Composable
private fun PaymentContent(session: StaffSession, data: JSONObject, onChanged: (String) -> Unit) {
    val rows = remember(data) { data.optJSONArray("payments") ?: JSONArray() }
    val scope = rememberCoroutineScope()
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
        item { Text("Riwayat transaksi: ${rows.length()}", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(rows.length()) { index ->
            val row = rows.optJSONObject(index) ?: JSONObject()
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                Text(row.optString("source_label", row.optString("source")), color = ModuleWhite, fontWeight = FontWeight.Bold)
                Text("Kode: ${row.optString("code")} • ${row.optString("status") }", color = ModuleMuted, fontSize = 11.sp)
                Text("Rp ${row.optString("amount")}", color = ModuleGreen, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                Text(row.optString("created_at"), color = ModuleMuted, fontSize = 9.sp)
                if (row.optString("source") == "offline" && row.optString("status").lowercase() == "pending") {
                    TextButton(onClick = {
                        scope.launch {
                            val result = runCatching { withContext(Dispatchers.IO) {
                                ManagementApi.post(session.accessToken, "/api/owner/offline/payments/manual-confirm", JSONObject().put("orderId", row.optString("order_id")))
                            } }
                            onChanged(result.fold({ "Pembayaran offline dikonfirmasi." }, { it.message ?: "Konfirmasi gagal." }))
                        }
                    }) { Text("Konfirmasi manual (Owner)", color = ModuleBlue) }
                }
            }
        }
        if (rows.length() == 0) item { Text("Belum ada transaksi.", color = ModuleMuted) }
    }
}

@Composable
private fun OverviewContent(data: JSONObject) {
    val stats = data.optJSONObject("stats") ?: JSONObject()
    Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        listOf(
            "Pendapatan total" to "Rp ${stats.optString("revenue", "0")}",
            "Pendapatan FT 5K" to "Rp ${stats.optString("scrimRevenue", "0")}",
            "Pendapatan Offline" to "Rp ${stats.optString("offlineRevenue", "0")}",
            "Pendaftar online" to stats.optString("participants", "0"),
            "Sesi aktif" to stats.optString("activeSessions", "0"),
            "Event offline berjalan" to stats.optString("runningOfflineEvents", "0"),
            "Pembayaran berhasil" to stats.optString("paidPayments", "0")
        ).forEach { (label, value) ->
            Row(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(label, color = ModuleMuted, fontSize = 11.sp)
                Text(value, color = ModuleWhite, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun ActivityContent(data: JSONObject) {
    val rows = data.optJSONArray("activity") ?: JSONArray()
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
        item { Text("Aktivitas terbaru", color = ModuleWhite, fontWeight = FontWeight.Bold) }
        items(rows.length()) { index ->
            val row = rows.optJSONObject(index) ?: JSONObject()
            Column(Modifier.fillMaxWidth().background(ModulePanel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                Text(row.optString("action"), color = ModuleWhite, fontWeight = FontWeight.SemiBold)
                Text("${row.optString("target_type")} • ${row.optString("created_at")}", color = ModuleMuted, fontSize = 10.sp)
            }
        }
        if (rows.length() == 0) item { Text("Belum ada aktivitas tercatat.", color = ModuleMuted) }
    }
}

@Composable
private fun PlaceholderContent(title: String, detail: String) {
    Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, color = ModuleWhite, fontWeight = FontWeight.Bold)
        Text(detail, color = ModuleMuted, fontSize = 12.sp, lineHeight = 18.sp)
    }
}
