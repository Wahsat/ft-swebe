package site.swebe.management

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color

/** Shared snapshot state so every screen uses the same persisted app theme. */
object SwebeThemeState {
    var dark by mutableStateOf(true)
}

object SwebePalette {
    val background: Color get() = if (SwebeThemeState.dark) Color(0xFF080D1A) else Color(0xFFF3F6FC)
    val surface: Color get() = if (SwebeThemeState.dark) Color(0xFF111A2B) else Color(0xFFFFFFFF)
    val surfaceAlt: Color get() = if (SwebeThemeState.dark) Color(0xFF172338) else Color(0xFFE9EEF8)
    val text: Color get() = if (SwebeThemeState.dark) Color(0xFFF4F7FF) else Color(0xFF172033)
    val muted: Color get() = if (SwebeThemeState.dark) Color(0xFF9AA9C2) else Color(0xFF64748B)
    val border: Color get() = if (SwebeThemeState.dark) Color(0xFF293750) else Color(0xFFD8E0EC)
    val purple: Color = Color(0xFF8152F3)
    val blue: Color = Color(0xFF4F8CFF)
    val green: Color = Color(0xFF20C997)
    val red: Color = Color(0xFFEF5B72)
    val gold: Color = Color(0xFFFFC857)
}
