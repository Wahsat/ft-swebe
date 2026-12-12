package site.swebe.management

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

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
    var tab by remember { mutableIntStateOf(0) }
    var detail by remember { mutableStateOf<Module?>(null) }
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
            Scaffold(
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
                    ModuleDetail(detail!!, { detail = null }, Modifier.padding(padding))
                } else when (tab) {
                    0 -> Dashboard(modules, { detail = modules[it] }, Modifier.padding(padding))
                    1 -> SimpleModulePage("Tour & Turnamen", modules.subList(2, 4), { detail = it }, Modifier.padding(padding))
                    2 -> SimpleModulePage("Pusat Pembayaran", modules.subList(4, 6), { detail = it }, Modifier.padding(padding))
                    3 -> ModuleDetail(modules[1], {}, Modifier.padding(padding))
                    else -> SimpleModulePage("Menu Pengelola", modules, { detail = it }, Modifier.padding(padding))
                }
            }
        }
    }
}

@Composable
private fun Dashboard(modules: List<Module>, open: (Int) -> Unit, modifier: Modifier = Modifier) {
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
                Text("Halo, Pengelola 👋", color = White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text("Semua aktivitas SWEBE dalam satu aplikasi.", color = Color(0xFFD0D9EF), fontSize = 12.sp)
                Spacer(Modifier.height(18.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(8.dp).background(Green, CircleShape))
                    Spacer(Modifier.width(7.dp))
                    Text("Tampilan awal • koneksi API belum aktif", color = Green, fontSize = 10.sp)
                }
            }
        }
        item {
            Text("Ringkasan Hari Ini", color = White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Metric("Pendapatan", "—", "Menunggu API", Modifier.weight(1f))
                Metric("Pendaftar", "—", "Menunggu API", Modifier.weight(1f))
            }
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Metric("Sesi Aktif", "—", "FT 5K", Modifier.weight(1f))
                Metric("Event Offline", "—", "Turnamen", Modifier.weight(1f))
            }
        }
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
        Text("Data akan tampil setelah koneksi API pengelola diaktifkan.", color = Muted, fontSize = 11.sp)
    }
}

@Composable
private fun ModuleDetail(module: Module, back: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().padding(20.dp)) {
        Text("‹  Kembali", color = Blue, fontSize = 14.sp, modifier = Modifier.clickable(onClick = back))
        Spacer(Modifier.height(26.dp))
        Text(module.icon, color = Purple, fontSize = 36.sp)
        Spacer(Modifier.height(12.dp))
        Text(module.title, color = White, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Text(module.subtitle, color = Muted, fontSize = 13.sp)
        Spacer(Modifier.height(22.dp))
        Column(Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(18.dp)).padding(16.dp)) {
            Text("Modul disiapkan", color = Green, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(7.dp))
            Text("Tampilan modul sedang dibangun. Data SWEBE akan dihubungkan setelah API dan hak akses diverifikasi.", color = Muted, fontSize = 12.sp, lineHeight = 18.sp)
        }
    }
}
