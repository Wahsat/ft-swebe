package site.swebe.management

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { SwebeManagementApp() }
    }
}

private data class ManagementModule(val title: String, val description: String)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SwebeManagementApp() {
    val modules = listOf(
        ManagementModule("Dashboard Pengelola", "Ringkasan aktivitas dan kondisi sistem SWEBE."),
        ManagementModule("Pengaturan Website", "Kontrol tampilan, konten, menu, dan status website."),
        ManagementModule("Manajemen Member", "Data member, status akun, riwayat, dan promo."),
        ManagementModule("FT 5K / Tour Online", "Sesi, peserta, pembayaran, dan tautan grup."),
        ManagementModule("Tour Offline", "Event BR/CS, kuota, multi-slot, dan peserta."),
        ManagementModule("SWEBE PAY", "Invoice, transaksi, rekonsiliasi, dan laporan pembayaran."),
        ManagementModule("SWEBE PAY Bridge", "Status perangkat dan koneksi notifikasi pembayaran."),
        ManagementModule("Laporan & Analitik", "Rekap transaksi, turnamen, dan performa."),
        ManagementModule("Admin & Hak Akses", "Pengelolaan staf dan pembatasan akses."),
        ManagementModule("Pembaruan Aplikasi", "Periksa versi terbaru tanpa menghapus aplikasi.")
    )

    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Scaffold(
                topBar = { TopAppBar(title = { Text("SWEBE MANAGEMENT") }) }
            ) { padding ->
                LazyColumn(
                    modifier = Modifier.padding(padding).fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    item {
                        Text(
                            "Pusat kendali ekosistem SWEBE",
                            style = MaterialTheme.typography.titleMedium,
                            modifier = Modifier.padding(bottom = 4.dp)
                        )
                    }
                    items(modules) { module ->
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text(module.title, style = MaterialTheme.typography.titleMedium)
                                Text(module.description, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
        }
    }
}
