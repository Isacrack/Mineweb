package com.quenqserver.app

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * Quenq Server en el móvil: una WebView a pantalla completa sobre el portal
 * que corre en tu PC/VPS (Node, puerto 3000 por defecto).
 *
 * La primera vez pide la dirección del servidor (la IP que la consola del PC
 * imprime al arrancar, p. ej. http://192.168.1.42:3000/play) y la recuerda.
 * Se puede cambiar cuando quieras desde el menú ⋮ de la app.
 *
 * Nota: la APK es el CLIENTE para jugar/ver el servidor desde el móvil y,
 * opcionalmente, puede SERVIR el portal+demo desde el propio teléfono
 * (menú «Servidor en este móvil», ver PhoneServer.kt). Los backends Paper
 * del multijugador real siguen en el PC o VPS: un móvil no es buen
 * anfitrión para tres servidores Paper (ver docs/MOBILE.md).
 */
class MainActivity : Activity() {

    private lateinit var root: FrameLayout
    private lateinit var webView: WebView

    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    // Servidor integrado (portal+demo desde este móvil), ver PhoneServer.kt
    private var phoneServer: PhoneServer? = null

    private val prefs by lazy { getSharedPreferences(PREFS, MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        root = FrameLayout(this)
        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                @Suppress("DEPRECATION")
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
            }
            setBackgroundColor(0xFF0B1220.toInt())
            webViewClient = WebViewClient()
            webChromeClient = object : WebChromeClient() {
                // Pantalla completa del cliente EaglercraftX dentro de la WebView.
                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    if (customView != null) {
                        callback?.onCustomViewHidden()
                        return
                    }
                    customView = view
                    customViewCallback = callback
                    root.removeView(webView)
                    root.addView(
                        view,
                        FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    )
                }

                override fun onHideCustomView() {
                    restoreWebView()
                }
            }
        }
        root.addView(webView)
        setContentView(root)

        val saved = prefs.getString(KEY_URL, null)?.takeIf { it.isNotBlank() }
        if (saved == null) {
            promptServerUrl()
        } else {
            webView.loadUrl(saved)
        }
    }

    override fun onCreateOptionsMenu(menu: Menu?): Boolean {
        val hosting = phoneServer?.isRunning == true
        menu?.add(0, MENU_PHONE_SERVER, 0, if (hosting) "Detener servidor de este móvil" else "Servidor en este móvil")
        menu?.add(0, MENU_CHANGE_URL, 1, "Cambiar servidor…")
        menu?.add(0, MENU_RELOAD, 2, "Recargar")
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        return when (item.itemId) {
            MENU_PHONE_SERVER -> {
                if (phoneServer?.isRunning == true) stopPhoneServer() else startPhoneServer()
                true
            }
            MENU_CHANGE_URL -> {
                promptServerUrl()
                true
            }
            MENU_RELOAD -> {
                webView.reload()
                true
            }
            else -> super.onOptionsItemSelected(item)
        }
    }

    override fun onBackPressed() {
        if (customView != null) {
            restoreWebView()
            return
        }
        @Suppress("DEPRECATION")
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        phoneServer?.stop()
        phoneServer = null
        webView.destroy()
        super.onDestroy()
    }

    /**
     * Hospeda el portal+demo desde este móvil (PhoneServer en el puerto 3000)
     * y muestra las URLs para otros dispositivos de la misma red.
     * Limitación: funciona mientras la app siga abierta; los mundos Paper
     * reales (multijugador con cliente EaglercraftX) siguen en el PC/VPS.
     */
    private fun startPhoneServer() {
        val server = phoneServer ?: PhoneServer(applicationContext).also { phoneServer = it }
        if (!server.start()) {
            Toast.makeText(this, "No se pudo abrir el puerto ${PhoneServer.DEFAULT_PORT} (¿ya está en uso?)", Toast.LENGTH_LONG).show()
            return
        }
        invalidateOptionsMenu()
        val ips = localIpv4s()
        val urls = if (ips.isEmpty()) {
            "En este móvil: http://127.0.0.1:${PhoneServer.DEFAULT_PORT}/play"
        } else {
            ips.joinToString("\n") { ip ->
                "Página: http://$ip:${PhoneServer.DEFAULT_PORT}/\nJugar:  http://$ip:${PhoneServer.DEFAULT_PORT}/play"
            }
        }
        AlertDialog.Builder(this)
            .setTitle("Servidor en este móvil")
            .setMessage(
                "El portal y la demo se están sirviendo DESDE este teléfono.\n\n" +
                    "$urls\n\n" +
                    "Compártelo con otros PC/móviles de la misma WiFi y mantén la app abierta. " +
                    "Los mundos multijugador reales (Lobby/Supervivencia/Creativa en Paper) siguen en el PC/VPS."
            )
            .setPositiveButton("Jugar aquí") { _, _ ->
                webView.loadUrl("http://127.0.0.1:${PhoneServer.DEFAULT_PORT}/play")
            }
            .setNegativeButton("Cerrar", null)
            .show()
    }

    private fun stopPhoneServer() {
        phoneServer?.stop()
        invalidateOptionsMenu()
        Toast.makeText(this, "Servidor de este móvil detenido", Toast.LENGTH_SHORT).show()
    }

    private fun localIpv4s(): List<String> {
        return try {
            val result = mutableListOf<String>()
            for (iface in NetworkInterface.getNetworkInterfaces().toList()) {
                if (!iface.isUp || iface.isLoopback) continue
                for (addr in iface.inetAddresses.toList()) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        addr.hostAddress?.let { if (it !in result) result.add(it) }
                    }
                }
            }
            // Privadas primero (192.168 / 10 / 172.16-31), como en el portal Node.
            result.sortedBy { ip ->
                when {
                    ip.startsWith("192.168.") || ip.startsWith("10.") -> 0
                    ip.startsWith("172.") -> 1
                    else -> 2
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun restoreWebView() {
        val view = customView ?: return
        root.removeView(view)
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        if (webView.parent == null) root.addView(webView)
    }

    private fun promptServerUrl() {
        val input = EditText(this).apply {
            hint = BuildConfig.DEFAULT_SERVER_URL
            setText(prefs.getString(KEY_URL, null) ?: "")
            inputType = android.text.InputType.TYPE_CLASS_TEXT or
                android.text.InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine(true)
        }
        AlertDialog.Builder(this)
            .setTitle("IP de tu servidor")
            .setMessage(
                "Escribe la dirección que imprime la consola del PC al arrancar " +
                    "Quenq-server (misma WiFi/red). Ejemplo:\n" +
                    BuildConfig.DEFAULT_SERVER_URL +
                    "\n\nEl teléfono y el PC deben estar en la misma red local."
            )
            .setView(input)
            .setPositiveButton("Entrar") { _, _ ->
                val url = normalizeUrl(input.text?.toString().orEmpty())
                if (url != null) {
                    prefs.edit().putString(KEY_URL, url).apply()
                    webView.loadUrl(url)
                } else {
                    promptServerUrl()
                }
            }
            .setNeutralButton("Servir en este móvil") { _, _ -> startPhoneServer() }
            .setNegativeButton("Cancelar", null)
            .setCancelable(true)
            .show()
    }

    private fun normalizeUrl(raw: String): String? {
        var url = raw.trim()
        if (url.isEmpty()) return null
        if (!url.startsWith("http://") && !url.startsWith("https://")) url = "http://$url"
        // Solo añadir "/" si no hay ruta (http://192.168.1.42:3000 -> ...:3000/).
        // Con ruta tipo /play no se toca: /play/ devolvería 404 en el portal.
        val afterScheme = url.substringAfter("://")
        if (!afterScheme.contains("/")) url = "$url/"
        return url
    }

    private companion object {
        const val PREFS = "quenq_server"
        const val KEY_URL = "server_url"
        const val MENU_PHONE_SERVER = 3
        const val MENU_CHANGE_URL = 1
        const val MENU_RELOAD = 2
    }
}
