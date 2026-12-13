package site.swebe.management

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class StaffSession(val accessToken: String, val role: String, val displayName: String?)

object ManagementApi {
    private const val SUPABASE_URL = "https://qghuaabahldrerqilxoq.supabase.co"
    private const val SUPABASE_KEY = "sb_publishable_u-aI5FrWEZmOcBV6odyn5w_XAU3jrrd"
    private const val WORKER_URL = "https://swebe.site"
    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    fun signIn(email: String, password: String): StaffSession {
        val body = JSONObject().put("email", email).put("password", password)
            .toString().toRequestBody(jsonType)
        val request = Request.Builder()
            .url("$SUPABASE_URL/auth/v1/token?grant_type=password")
            .header("apikey", SUPABASE_KEY)
            .post(body)
            .build()
        val response = client.newCall(request).execute()
        val text = response.body?.string().orEmpty()
        if (!response.isSuccessful) {
            val message = runCatching { JSONObject(text).optString("msg").ifBlank { JSONObject(text).optString("message") } }.getOrNull()
            throw IllegalStateException(message?.takeIf { it.isNotBlank() } ?: "Login gagal. Periksa email dan kata sandi.")
        }
        val accessToken = JSONObject(text).optString("access_token")
        if (accessToken.isBlank()) throw IllegalStateException("Token login tidak diterima.")
        val roleRequest = Request.Builder()
            .url("$WORKER_URL/api/me/role")
            .header("Authorization", "Bearer $accessToken")
            .get().build()
        val roleResponse = client.newCall(roleRequest).execute()
        val roleText = roleResponse.body?.string().orEmpty()
        if (!roleResponse.isSuccessful) throw IllegalStateException("Gagal memeriksa hak akses pengelola.")
        val roleJson = JSONObject(roleText)
        val role = roleJson.optString("role")
        if (role != "owner" && role != "admin") {
            throw IllegalStateException("Akun ini bukan akun pengelola SWEBE.")
        }
        return StaffSession(accessToken, role, roleJson.optString("displayName").takeIf { it.isNotBlank() && it != "null" })
    }

    fun verifySession(token: String): StaffSession {
        val request = Request.Builder().url("$WORKER_URL/api/me/role")
            .header("Authorization", "Bearer $token").get().build()
        val response = client.newCall(request).execute()
        val text = response.body?.string().orEmpty()
        if (!response.isSuccessful) throw IllegalStateException("Sesi berakhir. Silakan login kembali.")
        val data = JSONObject(text)
        val role = data.optString("role")
        if (role != "owner" && role != "admin") throw IllegalStateException("Akun tidak memiliki akses pengelola.")
        return StaffSession(token, role, data.optString("displayName").takeIf { it.isNotBlank() && it != "null" })
    }
    fun get(token: String, path: String): JSONObject = request(token, path, "GET", null)

    fun put(token: String, path: String, payload: JSONObject): JSONObject =
        request(token, path, "PUT", payload)

    fun post(token: String, path: String, payload: JSONObject): JSONObject =
        request(token, path, "POST", payload)

    fun patch(token: String, path: String, payload: JSONObject): JSONObject =
        request(token, path, "PATCH", payload)

    fun uploadBytes(token: String, path: String, bytes: ByteArray, contentType: String): JSONObject {
        require(path.startsWith("/api/owner/")) { "Endpoint pengelola tidak valid." }
        val request = Request.Builder().url(WORKER_URL + path)
            .header("Authorization", "Bearer $token")
            .header("Content-Type", contentType)
            .post(bytes.toRequestBody(contentType.toMediaType()))
            .build()
        val response = client.newCall(request).execute()
        val responseText = response.body?.string().orEmpty()
        val data = runCatching { JSONObject(responseText) }.getOrElse { JSONObject() }
        if (!response.isSuccessful || data.optBoolean("ok", true) == false) {
            throw IllegalStateException(data.optString("error").ifBlank { "Upload gagal (HTTP ${response.code})." })
        }
        return data
    }

    private fun request(token: String, path: String, method: String, payload: JSONObject?): JSONObject {
        require(path.startsWith("/api/owner/")) { "Endpoint pengelola tidak valid." }
        val builder = Request.Builder().url(WORKER_URL + path)
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
        val body = payload?.toString()?.toRequestBody(jsonType)
        when (method) {
            "GET" -> builder.get()
            "POST" -> builder.post(body ?: "{}".toRequestBody(jsonType))
            "PUT" -> builder.put(body ?: "{}".toRequestBody(jsonType))
            "PATCH" -> builder.patch(body ?: "{}".toRequestBody(jsonType))
            else -> throw IllegalArgumentException("Metode API tidak didukung.")
        }
        val response = client.newCall(builder.build()).execute()
        val responseText = response.body?.string().orEmpty()
        val data = runCatching { JSONObject(responseText) }.getOrElse { JSONObject().put("raw", responseText) }
        if (!response.isSuccessful || data.optBoolean("ok", true) == false) {
            throw IllegalStateException(data.optString("error").ifBlank { "Permintaan gagal (HTTP ${response.code})." })
        }
        return data
    }

    fun endpointForModule(title: String): String? = when (title) {
        "Pengaturan Website" -> "/api/owner/website-settings"
        "Manajemen Member" -> "/api/owner/members"
        "FT 5K / Tour Online" -> "/api/owner/participants"
        "Tour Offline" -> "/api/owner/offline/events"
        "SWEBE PAY" -> "/api/owner/payments"
        "Laporan & Analitik" -> "/api/owner/overview"
        "Admin & Hak Akses" -> "/api/owner/admins"
        "Notifikasi" -> "/api/owner/overview"
        else -> null
    }

}
