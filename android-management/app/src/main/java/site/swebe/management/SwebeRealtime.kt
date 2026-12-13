package site.swebe.management

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.Closeable
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/**
 * Receives metadata-only Supabase Broadcast invalidations.
 * All actual records are reloaded through authenticated Cloudflare Worker APIs.
 */
object SwebeRealtime {
    private const val SUPABASE_URL = "https://qghuaabahldrerqilxoq.supabase.co"
    private const val SUPABASE_KEY = "sb_publishable_u-aI5FrWEZmOcBV6odyn5w_XAU3jrrd"
    private const val TOPIC = "realtime:swebe:updates"
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    fun subscribe(
        accessToken: String,
        onUpdate: (table: String, operation: String) -> Unit,
        onConnection: (Boolean) -> Unit = {}
    ): Closeable {
        val closed = java.util.concurrent.atomic.AtomicBoolean(false)
        val ref = AtomicLong(1)
        val request = Request.Builder()
            .url("$SUPABASE_URL/realtime/v1/websocket?apikey=$SUPABASE_KEY&vsn=1.0.0")
            .build()

        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                onConnection(false)
                val join = JSONObject()
                    .put("topic", TOPIC)
                    .put("event", "phx_join")
                    .put("payload", JSONObject()
                        .put("config", JSONObject()
                            .put("broadcast", JSONObject().put("self", false))
                            .put("presence", JSONObject().put("key", ""))
                            .put("postgres_changes", org.json.JSONArray())
                            .put("private", false))
                        .put("access_token", accessToken))
                    .put("ref", ref.getAndIncrement())
                webSocket.send(join.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val message = runCatching { JSONObject(text) }.getOrNull() ?: return
                val event = message.optString("event")
                if (event == "phx_reply") {
                    val reply = message.optJSONObject("payload")
                    onConnection(reply?.optString("status") == "ok")
                    return
                }
                if (event != "broadcast") return
                val payload = message.optJSONObject("payload") ?: return
                if (payload.optString("event") != "db_change") return
                val data = payload.optJSONObject("payload") ?: return
                val table = data.optString("table")
                val operation = data.optString("operation")
                if (table.isNotBlank()) onUpdate(table, operation)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                onConnection(false)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onConnection(false)
            }
        }

        val socket = client.newWebSocket(request, listener)
        return Closeable {
            if (closed.compareAndSet(false, true)) {
                onConnection(false)
                socket.close(1000, "Screen closed")
            }
        }
    }
}
