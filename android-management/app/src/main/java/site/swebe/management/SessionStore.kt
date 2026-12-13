package site.swebe.management

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

object SessionStore {
    private const val PREFS = "swebe_management_secure_session"
    private const val TOKEN = "access_token"

    private fun preferences(context: Context) = EncryptedSharedPreferences.create(
        context,
        PREFS,
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun read(context: Context): String? = runCatching { preferences(context).getString(TOKEN, null) }.getOrNull()
    fun save(context: Context, token: String) { preferences(context).edit().putString(TOKEN, token).apply() }
    fun clear(context: Context) { runCatching { preferences(context).edit().remove(TOKEN).apply() } }
}
