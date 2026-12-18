package com.quenqserver.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Mini servidor HTTP integrado en la APK: sirve el portal y la demo desde
 * el propio teléfono (assets/web, sincronizados desde public/ al compilar)
 * para que otros dispositivos entren con http://<IP-del-móvil>:3000/play.
 *
 * Alcance honesto: esto aloja el PORTAL + DEMO. El multijugador real
 * (backends Paper/EaglerXServer + gateway WebSocket) sigue necesitando un
 * PC/VPS; aquí /api/status responde "sin conexión" para esos backends y
 * /client/ devuelve 404 explicativo, igual que el portal sin cliente.
 */
class PhoneServer(
    context: Context,
    private val port: Int = DEFAULT_PORT
) {
    private val appContext: Context = context.applicationContext
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var executor = Executors.newCachedThreadPool()

    val isRunning: Boolean get() = running.get()

    /** Arranca el socket; devuelve false si el puerto está ocupado/error. */
    fun start(): Boolean {
        if (running.get()) return true
        val socket = try {
            ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(port))
            }
        } catch (e: Exception) {
            return false
        }
        serverSocket = socket
        running.set(true)
        executor = Executors.newCachedThreadPool()
        Thread({ loop(socket) }, "quenq-phone-server").apply {
            isDaemon = true
            start()
        }
        return true
    }

    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        executor.shutdownNow()
    }

    private fun loop(socket: ServerSocket) {
        while (running.get()) {
            val client = try {
                socket.accept()
            } catch (e: Exception) {
                break // socket cerrado por stop() o error grave: salir del bucle
            }
            executor.execute { handle(client) }
        }
    }

    private fun handle(client: Socket) {
        client.use { socket ->
            try {
                socket.soTimeout = 10_000
                val reader = BufferedReader(InputStreamReader(socket.getInputStream(), "UTF-8"))
                val requestLine = reader.readLine() ?: return
                var line: String?
                do {
                    line = reader.readLine()
                } while (!line.isNullOrEmpty())

                val parts = requestLine.split(" ")
                val method = parts.getOrElse(0) { "GET" }
                val rawPath = parts.getOrElse(1) { "/" }
                val headOnly = method == "HEAD"
                if (method != "GET" && !headOnly) {
                    respond(socket, 405, "text/plain; charset=utf-8", "Método no permitido".toByteArray(), headOnly)
                    return
                }
                val path = decodedPath(rawPath)
                when {
                    path == "/healthz" -> respondJson(socket, healthJson(), headOnly)
                    path == "/api/config" -> respondJson(socket, publicConfigJson(), headOnly)
                    path == "/api/status" -> respondJson(socket, statusJson(), headOnly)
                    path.startsWith("/client/") -> respond(
                        socket, 404, "text/plain; charset=utf-8",
                        "Cliente no instalado en el servidor del móvil. El multijugador real necesita el portal del PC/VPS con el cliente en public/client/.".toByteArray(),
                        headOnly
                    )
                    else -> serveAsset(socket, path, headOnly)
                }
            } catch (_: Exception) {
                // Cliente que cuelga o cierra antes de tiempo: ignorar en silencio.
            }
        }
    }

    private fun decodedPath(rawPath: String): String {
        val withoutQuery = rawPath.substringBefore("?")
        return try {
            URLDecoder.decode(withoutQuery, "UTF-8")
        } catch (_: Exception) {
            withoutQuery
        }
    }

    private fun serveAsset(socket: Socket, path: String, headOnly: Boolean) {
        val assetPath = when (path) {
            "/", "/index.html" -> "web/index.html"
            "/play", "/play/" -> "web/play/index.html"
            else -> {
                if (path.split("/").contains("..")) {
                    respond(socket, 404, "text/plain; charset=utf-8", "404 — Página no encontrada".toByteArray(), headOnly)
                    return
                }
                "web" + path
            }
        }
        val body = try {
            appContext.assets.open(assetPath).use { it.readBytes() }
        } catch (_: Exception) {
            respond(socket, 404, "text/plain; charset=utf-8", "404 — Página no encontrada".toByteArray(), headOnly)
            return
        }
        val type = when (assetPath.substringAfterLast(".", "")) {
            "html" -> "text/html; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "js" -> "text/javascript; charset=utf-8"
            "json" -> "application/json; charset=utf-8"
            "webmanifest" -> "application/manifest+json"
            "png" -> "image/png"
            "svg" -> "image/svg+xml"
            "ico" -> "image/x-icon"
            else -> "application/octet-stream"
        }
        val cache = if (assetPath.endsWith(".html")) "no-cache" else "public, max-age=300"
        respond(socket, 200, type, body, headOnly, cache)
    }

    private fun respondJson(socket: Socket, json: JSONObject, headOnly: Boolean) {
        respond(socket, 200, "application/json; charset=utf-8", json.toString().toByteArray(Charsets.UTF_8), headOnly, "no-store")
    }

    private fun respond(
        socket: Socket,
        status: Int,
        contentType: String,
        body: ByteArray,
        headOnly: Boolean,
        cacheControl: String = "no-cache"
    ) {
        val reason = when (status) {
            200 -> "OK"
            404 -> "Not Found"
            405 -> "Method Not Allowed"
            else -> "Error"
        }
        val headers = StringBuilder()
            .append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
            .append("Content-Type: ").append(contentType).append("\r\n")
            .append("Content-Length: ").append(body.size).append("\r\n")
            .append("Cache-Control: ").append(cacheControl).append("\r\n")
            .append("Connection: close\r\n")
            .append("\r\n")
            .toString()
        val out = socket.getOutputStream()
        out.write(headers.toByteArray(Charsets.US_ASCII))
        if (!headOnly) out.write(body)
        out.flush()
    }

    // ---------- /api/* generados desde assets/web/config.json ----------

    private fun readConfig(): JSONObject {
        return try {
            val text = appContext.assets.open("web/config.json").use {
                it.readBytes().toString(Charsets.UTF_8)
            }
            JSONObject(text)
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun configServers(): JSONArray {
        val cfg = readConfig()
        val servers = cfg.optJSONArray("servers")
        if (servers != null && servers.length() > 0) return servers
        // Respaldo si falta el archivo sincronizado: los 3 mundos del portal.
        return JSONArray()
            .put(JSONObject().put("id", "lobby").put("name", "Lobby").put("capacity", 80).put("publicPath", "/ws/lobby"))
            .put(JSONObject().put("id", "supervivencia").put("name", "Supervivencia").put("capacity", 40).put("publicPath", "/ws/supervivencia"))
            .put(JSONObject().put("id", "creativa").put("name", "Creativa").put("capacity", 40).put("publicPath", "/ws/creativa"))
    }

    private fun publicConfigJson(): JSONObject {
        val cfg = readConfig()
        val out = JSONObject()
        out.put("site", cfg.optJSONObject("site") ?: JSONObject().put("name", "Quenq Server"))
        out.put("setupMode", cfg.optBoolean("setupMode", true))
        out.put("clientInstalled", false)
        out.put("phoneHosted", true)
        val pub = JSONArray()
        val servers = configServers()
        for (i in 0 until servers.length()) {
            val s = servers.optJSONObject(i) ?: continue
            pub.put(
                JSONObject()
                    .put("id", s.optString("id"))
                    .put("name", s.optString("name"))
                    .put("description", s.optString("description"))
                    .put("gamemode", s.optString("gamemode"))
                    .put("capacity", s.optInt("capacity", 0))
                    .put("publicPath", s.optString("publicPath"))
            )
        }
        out.put("servers", pub)
        return out
    }

    private fun statusJson(): JSONObject {
        val cfg = readConfig()
        val out = JSONObject()
        out.put("setupMode", cfg.optBoolean("setupMode", true))
        val formatter = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        formatter.timeZone = TimeZone.getTimeZone("UTC")
        out.put("checkedAt", formatter.format(java.util.Date()))
        val servers = configServers()
        val arr = JSONArray()
        for (i in 0 until servers.length()) {
            val s = servers.optJSONObject(i) ?: continue
            arr.put(
                JSONObject()
                    .put("id", s.optString("id"))
                    .put("name", s.optString("name"))
                    .put("online", false)
                    .put("latencyMs", JSONObject.NULL)
                    .put("capacity", s.optInt("capacity", 0))
                    .put("players", JSONObject.NULL)
            )
        }
        out.put("servers", arr)
        return out
    }

    private fun healthJson(): JSONObject {
        val cfg = readConfig()
        return JSONObject()
            .put("ok", true)
            .put("setupMode", cfg.optBoolean("setupMode", true))
            .put("clientInstalled", false)
            .put("phoneHosted", true)
            .put("port", port)
    }

    companion object {
        const val DEFAULT_PORT = 3000
    }
}
