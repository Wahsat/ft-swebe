package site.swebe.management

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale

private val Navy = Color(0xFF070D1D)
private val Panel = Color(0xFF111C34)
private val Purple = Color(0xFF873CFF)
private val Blue = Color(0xFF268BFF)
private val Muted = Color(0xFF9EABC5)
private val White = Color(0xFFF5F7FF)
private val Green = Color(0xFF29D98B)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { SwebeManagementApp() }
    }
}

private data class Module(val icon: String, val title: String, val subtitle: String)

@Composable
private fun SwebeManagementApp() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var session by remember { mutableStateOf<StaffSession?>(null) }
    var checking by remember { mutableStateOf(true) }
    var tab by remember { mutableIntStateOf(0) }
    var detail by remember { mutableStateOf<Module?>(null) }

    LaunchedEffect(Unit) {
        val saved = SessionStore.read(context)
        if (!saved.isNullOrBlank()) {
            val restored = withContext(Dispatchers.IO) { runCatching { ManagementApi.verifySession(saved) }.getOrNull() }
            session = restored
            if (restored == null) SessionStore.clear(context)
        }
        checking = false
    }

    val modules = listOf(
        Module("⚙", "Pengaturan Website", "Banner, menu, tema, konten"),
        Module("♟", "Manajemen Member", "Data, status, riwayat, promo"),
        Module("🏆", "FT 5K / Tour Online", "Sesi, peserta, grup WhatsApp"),
        Module("▦", "Tour Offline", "Event BR/CS, slot, pembayaran"),
        Module("▣", "SWEBE PAY", "Invoice, transaksi, rekonsiliasi"),
        Module("▣", "PAY Bridge", "Perangkat, koneksi, log"),
        Module("▥", "Laporan & Analitik", "Pendapatan dan performa"),
        Module("♜", "Admin & Hak Akses", "Staf dan izin pengelolaan"),
        Module("♧", "Notifikasi", "Aktivitas dan peringatan sistem"),
        Module("↻", "Pembaruan Aplikasi", "Versi dan update aman")
    )

    MaterialTheme {
        Surface(Modifier.fillMaxSize(), color = Navy) {
            when {
                checking -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = Blue)
                }
                session == null -> LoginScreen(
                    onLogin = { email, password, report ->
                        scope.launch {
                            report(null)
                            val result = withContext(Dispatchers.IO) {
                                runCatching { ManagementApi.signIn(email, password) }
                            }
                            result.onSuccess {
                                SessionStore.save(context, it.accessToken)
                                session = it
                            }.onFailure { report(it.message ?: "Login gagal.") }
                        }
                    }
                )
                else -> Scaffold(
                    containerColor = Navy,
                    bottomBar = {
                        NavigationBar(containerColor = Panel) {
                            listOf("Beranda", "Tour", "PAY", "Member", "Akun").forEachIndexed { i, label ->
                                NavigationBarItem(
                                    selected = tab == i && detail == null,
                                    onClick = { tab = i; detail = null },
                                    icon = { Text(listOf("⌂", "🏆", "▣", "♟", "☻")[i], fontSize = 18.sp) },
                                    label = { Text(label, fontSize = 10.sp) }
                                )
                            }
                        }
                    }
                ) { padding ->
                    if (detail != null) {
                        ModuleDetail(session!!, detail!!, { detail = null }, Modifier.padding(padding))
                    } else when (tab) {
                        0 -> Dashboard(session!!, { detail = modules[it] }, Modifier.padding(padding))
                        1 -> SimpleModulePage("Tour & Turnamen", modules.subList(2, 4), { detail = it }, Modifier.padding(padding))
                        2 -> SimpleModulePage("Pusat Pembayaran", modules.subList(4, 6), { detail = it }, Modifier.padding(padding))
                        3 -> ModuleDetail(session!!, modules[1], { detail = null }, Modifier.padding(padding))
                        else -> AccountPage(session!!, onLogout = {
                            SessionStore.clear(context)
                            session = null
                            tab = 0
                        }, modifier = Modifier.padding(padding))
                    }
                }
            }
        }
    }
}

@Composable
private fun LoginScreen(onLogin: (String, String, (String?) -> Unit) -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().background(Navy).padding(horizontal = 26.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("SWEBE", color = White, fontSize = 32.sp, fontWeight = FontWeight.Black, letterSpacing = 2.sp)
        Text("M A N A G E M E N T", color = Blue, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(34.dp))
        Text("Selamat datang kembali", color = White, fontSize = 23.sp, fontWeight = FontWeight.Bold)
        Text("Masuk menggunakan akun pengelola SWEBE.", color = Muted, fontSize = 12.sp)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(
            value = email, onValueChange = { email = it; error = null },
            modifier = Modifier.fillMaxWidth(), singleLine = true,
            label = { Text("Email pengelola") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            colors = loginFieldColors()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password, onValueChange = { password = it; error = null },
            modifier = Modifier.fillMaxWidth(), singleLine = true,
            label = { Text("Kata sandi") },
            visualTransformation = PasswordVisualTransformation(),
            colors = loginFieldColors()
        )
        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Text(error!!, color = Color(0xFFFF8585), fontSize = 12.sp)
        }
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = {
                loading = true
                onLogin(email.trim(), password) { message -> error = message; loading = message == null && error == null }
            },
            enabled = !loading && email.isNotBlank() && password.isNotBlank(),
            modifier = Modifier.fillMaxWidth().height(52.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Purple),
            shape = RoundedCornerShape(14.dp)
        ) {
            if (loading) CircularProgressIndicator(Modifier.size(20.dp), color = White, strokeWidth = 2.dp)
            else Text("MASUK", fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(18.dp))
        Text("Akses hanya untuk akun dengan peran pengelola aktif.", color = Muted, fontSize = 10.sp)
    }
}

@Composable
private fun loginFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = White, unfocusedTextColor = White,
    focusedBorderColor = Blue, unfocusedBorderColor = Color(0xFF344462),
    focusedLabelColor = Blue, unfocusedLabelColor = Muted,
    cursorColor = Blue
)

@Composable
private fun Dashboard(session: StaffSession, open: (Int) -> Unit, modifier: Modifier = Modifier) {
    var dashboardStats by remember { mutableStateOf<JSONObject?>(null) }
    var dashboardLoading by remember { mutableStateOf(true) }
    var dashboardError by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(session.accessToken) {
        dashboardLoading = true
        dashboardError = null
        runCatching { withContext(Dispatchers.IO) { ManagementApi.get(session.accessToken, "/api/owner/overview") } }
            .onSuccess { dashboardStats = it.optJSONObject("stats") }
            .onFailure { dashboardError = it.message ?: "Gagal memuat ringkasan." }
        dashboardLoading = false
    }
    val modules = listOf(
        Module("⚙", "Pengaturan Website", "Banner, menu, tema, konten"),
        Module("♟", "Manajemen Member", "Data, status, riwayat, promo"),
        Module("🏆", "FT 5K / Tour Online", "Sesi, peserta, grup WhatsApp"),
        Module("▦", "Tour Offline", "Event BR/CS, slot, pembayaran"),
        Module("▣", "SWEBE PAY", "Invoice, transaksi, rekonsiliasi"),
        Module("▣", "PAY Bridge", "Perangkat, koneksi, log"),
        Module("▥", "Laporan & Analitik", "Pendapatan dan performa"),
        Module("♜", "Admin & Hak Akses", "Staf dan izin pengelolaan"),
        Module("♧", "Notifikasi", "Aktivitas dan peringatan sistem"),
        Module("↻", "Pembaruan Aplikasi", "Versi dan update aman")
    )
    LazyColumn(
        modifier.fillMaxSize(),
        contentPadding = PaddingValues(18.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text("SWEBE", color = White, fontSize = 24.sp, fontWeight = FontWeight.Black, letterSpacing = 1.5.sp)
                    Text("M A N A G E M E N T", color = Blue, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                }
                Box(Modifier.size(42.dp).background(Panel, CircleShape), contentAlignment = Alignment.Center) {
                    Text("●", color = Green, fontSize = 15.sp)
                }
            }
        }
        item {
            Column(
                Modifier.fillMaxWidth().background(
                    Brush.linearGradient(listOf(Color(0xFF4520A8), Color(0xFF123F88), Panel)),
                    RoundedCornerShape(24.dp)
                ).padding(20.dp)
            ) {
                Text("PUSAT KENDALI SWEBE", color = Color(0xFFD9D3FF), fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.3.sp)
                Spacer(Modifier.height(10.dp))
                Text("Halo, ${session.displayName ?: "Pengelola"} 👋", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text("Semua aktivitas SWEBE dalam satu aplikasi.", color = Color(0xFFD0D9EF), fontSize = 12.sp)
                Spacer(Modifier.height(18.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(8.dp).background(Green, CircleShape))
                    Spacer(Modifier.width(7.dp))
                    Text("Akses ${session.role.uppercase()} terverifikasi", color = Green, fontSize = 10.sp)
                }
            }
        }
        item {
            Text("Ringkasan Hari Ini", color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Metric("Pendapatan", dashboardStats?.optString("revenue")?.takeIf { it != null }?.let { formatRupiah(it.toLongOrNull() ?: 0L) } ?: if (dashboardLoading) "Memuat…" else "—", "Total tercatat", Modifier.weight(1f))
                Metric("Pendaftar", dashboardStats?.optString("participants") ?: if (dashboardLoading) "…" else "—", "Online aktif/menunggu", Modifier.weight(1f))
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Metric("Sesi Aktif", dashboardStats?.optString("activeSessions") ?: if (dashboardLoading) "…" else "—", "FT 5K", Modifier.weight(1f))
                Metric("Event Offline", dashboardStats?.optString("runningOfflineEvents") ?: if (dashboardLoading) "…" else "—", "Sedang berjalan", Modifier.weight(1f))
            }
        }
        if (dashboardError != null) item { Text("Ringkasan belum dapat dimuat: $dashboardError", color = Color(0xFFFF8585), fontSize = 11.sp) }
        item { Text("Menu Utama", color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
        items(modules.size / 2) { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ModuleCard(modules[row * 2], Modifier.weight(1f)) { open(row * 2) }
                ModuleCard(modules[row * 2 + 1], Modifier.weight(1f)) { open(row * 2 + 1) }
            }
        }
        item { Text("SWEBE MANAGEMENT • v1.0.0", color = Muted, fontSize = 10.sp, modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) }
    }
}

@Composable
private fun Metric(title: String, value: String, note: String, modifier: Modifier = Modifier) {
    Column(modifier.background(Panel, RoundedCornerShape(18.dp)).padding(14.dp)) {
        Text(title, color = Muted, fontSize = 11.sp)
        Spacer(Modifier.height(7.dp))
        Text(value, color = White, fontSize = 23.sp, fontWeight = FontWeight.Bold)
        Text(note, color = Blue, fontSize = 10.sp)
    }
}

@Composable
private fun ModuleCard(module: Module, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Column(
        modifier.height(112.dp).background(Panel, RoundedCornerShape(18.dp)).clickable(onClick = onClick).padding(13.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Text(module.icon, color = Color(0xFFB68AFF), fontSize = 23.sp)
        Column {
            Text(module.title, color = White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(module.subtitle, color = Muted, fontSize = 9.sp, lineHeight = 12.sp)
        }
    }
}

@Composable
private fun SimpleModulePage(title: String, modules: List<Module>, open: (Module) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().padding(18.dp)) {
        Text(title, color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(18.dp))
        modules.forEach { ModuleCard(it, Modifier.fillMaxWidth().padding(bottom = 10.dp)) { open(it) } }
        Text("Data akan tampil setelah API modul dihubungkan.", color = Muted, fontSize = 11.sp)
    }
}

@Composable
private fun ModuleDetail(session: StaffSession, module: Module, back: () -> Unit, modifier: Modifier = Modifier) {
    val endpoint = ManagementApi.endpointForModule(module.title)
    var loading by remember(module.title) { mutableStateOf(endpoint != null) }
    var error by remember(module.title) { mutableStateOf<String?>(null) }
    var result by remember(module.title) { mutableStateOf<JSONObject?>(null) }
    val scope = rememberCoroutineScope()
    fun refresh() {
        if (endpoint == null) return
        loading = true
        error = null
        scope.launch {
            runCatching { withContext(Dispatchers.IO) { ManagementApi.get(session.accessToken, endpoint) } }
                .onSuccess { result = it }
                .onFailure { error = it.message ?: "Gagal memuat data." }
            loading = false
        }
    }
    LaunchedEffect(module.title, session.accessToken) { refresh() }

    Column(modifier.fillMaxSize().padding(18.dp)) {
        Text("‹  Kembali", color = Blue, fontSize = 14.sp, modifier = Modifier.clickable(onClick = back))
        Spacer(Modifier.height(22.dp))
        Text(module.icon, color = Purple, fontSize = 34.sp)
        Text(module.title, color = White, fontSize = 23.sp, fontWeight = FontWeight.Bold)
        Text(module.subtitle, color = Muted, fontSize = 12.sp)
        Spacer(Modifier.height(16.dp))
        if (endpoint != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = { refresh() }, enabled = !loading, colors = ButtonDefaults.buttonColors(containerColor = Purple)) {
                    Text(if (loading) "Memuat…" else "Muat ulang")
                }
                Text("Terhubung ke SWEBE API", color = Green, fontSize = 10.sp)
            }
            Spacer(Modifier.height(12.dp))
            when {
                loading -> Box(Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Blue) }
                error != null -> Text(error!!, color = Color(0xFFFF8585), fontSize = 12.sp)
                result != null -> {
                    Text("Data dari server", color = Green, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(8.dp))
                    Text(result!!.toString(2), color = White, fontSize = 10.sp, lineHeight = 15.sp)
                }
            }
            if (module.title == "FT 5K / Tour Online") {
                Spacer(Modifier.height(14.dp))
                Text("Jadwal sesi dan pengaturan link WhatsApp akan ditambahkan pada kontrol Tour berikutnya.", color = Muted, fontSize = 11.sp)
            }
            if (module.title == "PAY Bridge") {
                Text("Koneksi perangkat Bridge memerlukan layanan Android khusus dan pairing perangkat. Bagian ini belum diaktifkan.", color = Muted, fontSize = 11.sp)
            }
        } else {
            Text(
                when (module.title) {
                    "PAY Bridge" -> "Integrasi Bridge belum diaktifkan. Tahap ini memerlukan Notification Listener, pairing perangkat, antrean pengiriman, dan layanan latar Android."
                    "Pembaruan Aplikasi" -> "Sistem update aman belum diaktifkan. Identitas aplikasi dan kebijakan update sudah disiapkan; distribusi rilis perlu konfigurasi signing."
                    else -> "Modul ini belum tersedia."
                },
                color = Muted, fontSize = 12.sp, lineHeight = 18.sp
            )
        }
    }
}

private fun formatRupiah(value: Long): String =
    NumberFormat.getCurrencyInstance(Locale("id", "ID")).format(value).replace(",00", "")

@Composable
private fun AccountPage(session: StaffSession, onLogout: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().padding(20.dp)) {
        Text("Akun Pengelola", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(18.dp))
        Text(session.displayName ?: "Pengelola SWEBE", color = White, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text("Peran: ${session.role.uppercase()}", color = Muted, fontSize = 12.sp)
        Spacer(Modifier.height(24.dp))
        OutlinedButton(onClick = onLogout, modifier = Modifier.fillMaxWidth()) {
            Text("Keluar dari aplikasi", color = White)
        }
    }
}
