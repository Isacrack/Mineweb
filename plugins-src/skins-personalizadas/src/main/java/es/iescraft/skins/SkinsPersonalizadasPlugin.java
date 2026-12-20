package es.iescraft.skins;

import com.destroystokyo.paper.profile.PlayerProfile;
import com.destroystokyo.paper.profile.ProfileProperty;
import com.sun.net.httpserver.HttpServer;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.plugin.java.JavaPlugin;

/**
 * SkinsPersonalizadas (IES Craft, servidor 26.2).
 *
 * Cada jugador puede tener SU skin personalizada, guardada por su UUID:
 *  - Subes el PNG: lo copias a {@code plugins/SkinsPersonalizadas/skins/<TuNombre>.png}
 *    en el PC servidor y luego escribes {@code /skin aplicar} en el juego, o
 *    pegas su URL directa con {@code /skin <url-del-png>} (p. ej. el enlace
 *    directo a un PNG subido a cualquier alojamiento de imagenes).
 *  - El plugin valida que sea una plantilla Minecraft de 64x64 (o 64x32),
 *    lo guarda como {@code skins/<uuid>.png} y lo aplica a tu perfil con
 *    {@code setPlayerProfile}: los demas jugadores ven tu skin al entrar
 *    (y se reaplica sola en cada entrada). Tu propia vista puede necesitar
 *    reentrar (salir y volver a entrar) para refrescarse.
 *
 * Como descarga la skin el cliente de los demas depende del {@code modo}:
 *  - {@code local} (por defecto, sin Internet): el plugin sirve los PNG en
 *    su puerto local y el perfil apunta a esa URL (modo offline, sin firma).
 *    {@code url-publica} debe ser la IP del PC servidor en tu LAN.
 *  - {@code mineskin}: el PNG se firma con MineSkin y el perfil lleva el par
 *    valor+firma de Mojang (descarga desde textures.minecraft.net). Necesita
 *    Internet en el servidor; la clave API es opcional.
 *
 * Zona Guest_ quitada a proposito: si {@code saltar-usuarios-guest} es true
 * (por defecto), el plugin no crea ni aplica skins a perfiles automaticos
 * {@code Guest_...} ni guarda ninguna entrada con ese nombre: solo UUIDs
 * de usuarios reales. Sin skin guardada no se toca tu perfil (skin por
 * defecto del cliente).
 */
public final class SkinsPersonalizadasPlugin extends JavaPlugin implements Listener, CommandExecutor, TabCompleter {

    private static final int MAX_PNG_BYTES = 1_048_576;
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private static final class SkinData {
        String nombre = "";
        String modelo = "clasico";
        String valor;
        String firma;
        String origen = "";
    }

    private final Map<UUID, SkinData> skins = new ConcurrentHashMap<>();
    private final Set<UUID> generando = ConcurrentHashMap.newKeySet();
    private File skinsDir;
    private File datosFile;
    private HttpServer http;
    private String modo = "local";
    private String urlPublica = "";
    private String apiKey = "";
    private int puertoLocal = 8092;
    private boolean saltarGuest = true;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        String m = String.valueOf(getConfig().getString("modo", "local")).trim().toLowerCase(Locale.ROOT);
        if (!m.equals("local") && !m.equals("mineskin")) {
            getLogger().warning("modo '" + m + "' no valido: se usa 'local'.");
            m = "local";
        }
        modo = m;
        apiKey = String.valueOf(getConfig().getString("mineskin-api-key", "")).trim();
        puertoLocal = getConfig().getInt("puerto-local", 8092);
        if (puertoLocal < 1024 || puertoLocal > 65535) {
            puertoLocal = 8092;
        }
        urlPublica = String.valueOf(getConfig().getString("url-publica",
                "http://127.0.0.1:" + puertoLocal)).trim();
        while (urlPublica.endsWith("/")) {
            urlPublica = urlPublica.substring(0, urlPublica.length() - 1);
        }
        if (urlPublica.isEmpty()) {
            urlPublica = "http://127.0.0.1:" + puertoLocal;
        }
        saltarGuest = getConfig().getBoolean("saltar-usuarios-guest", true);

        skinsDir = new File(getDataFolder(), "skins");
        if (!skinsDir.exists()) {
            skinsDir.mkdirs();
        }
        datosFile = new File(getDataFolder(), "skins.yml");
        cargarDatos();
        escribirLeemeSiFalta();

        if (modo.equals("local")) {
            iniciarHttpLocal();
        }
        if (getCommand("skin") != null) {
            getCommand("skin").setExecutor(this);
            getCommand("skin").setTabCompleter(this);
        }
        Bukkit.getPluginManager().registerEvents(this, this);
        getLogger().info("SkinsPersonalizadas activado (modo " + modo + ", " + skins.size() + " skins guardadas).");
    }

    @Override
    public void onDisable() {
        if (http != null) {
            http.stop(0);
            http = null;
        }
        guardarDatos();
    }

    // ---------- Persistencia ----------

    private void cargarDatos() {
        if (datosFile == null || !datosFile.exists()) return;
        YamlConfiguration yaml = YamlConfiguration.loadConfiguration(datosFile);
        for (String key : yaml.getKeys(false)) {
            ConfigurationSection sec = yaml.getConfigurationSection(key);
            if (sec == null) continue;
            try {
                SkinData d = new SkinData();
                d.nombre = sec.getString("nombre", "");
                d.modelo = sec.getString("modelo", "clasico");
                d.valor = sec.getString("valor");
                d.firma = sec.getString("firma");
                d.origen = sec.getString("origen", "");
                skins.put(UUID.fromString(key), d);
            } catch (IllegalArgumentException ignored) {
                // Clave no-UUID en skins.yml: se ignora.
            }
        }
    }

    private synchronized void guardarDatos() {
        if (datosFile == null) return;
        YamlConfiguration yaml = new YamlConfiguration();
        skins.forEach((uuid, d) -> {
            String base = uuid.toString();
            yaml.set(base + ".nombre", d.nombre);
            yaml.set(base + ".modelo", d.modelo);
            yaml.set(base + ".valor", d.valor);
            yaml.set(base + ".firma", d.firma);
            yaml.set(base + ".origen", d.origen);
        });
        try {
            yaml.save(datosFile);
        } catch (IOException e) {
            getLogger().warning("No se pudo guardar skins.yml: " + e.getMessage());
        }
    }

    private void escribirLeemeSiFalta() {
        File leeme = new File(skinsDir, "LEEME.txt");
        if (leeme.exists()) return;
        String texto = "Aqui van las skins PNG de los jugadores (plantilla Minecraft 64x64 o 64x32).\n"
                + "Sube tu skin copiando tu PNG con TU NOMBRE de usuario, asi: <TuNombre>.png\n"
                + "y luego escribe en el juego: /skin aplicar\n"
                + "O pega la URL directa al PNG en el chat: /skin <url-del-png>\n"
                + "Al aplicar, el plugin lo guarda como <uuid>.png y lo recuerda para tus siguientes entradas.\n"
                + "No se crean skins para perfiles Guest_...: usa siempre tu nombre real.\n";
        try {
            Files.writeString(leeme.toPath(), texto, StandardCharsets.UTF_8);
        } catch (IOException e) {
            getLogger().warning("No se pudo crear skins/LEEME.txt: " + e.getMessage());
        }
    }

    // ---------- Zona Guest_ quitada ----------

    private static boolean esGuest(String name) {
        return name != null && name.length() >= 6 && name.regionMatches(true, 0, "Guest_", 0, 6);
    }

    private boolean saltarPorGuest(Player player) {
        return saltarGuest && esGuest(player.getName());
    }

    // ---------- Entrada: reaplicar tu skin guardada ----------

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        if (!skins.containsKey(player.getUniqueId())) return;
        Bukkit.getScheduler().runTaskLater(this, () -> {
            if (player.isOnline()) {
                aplicarGuardada(player);
            }
        }, 20L);
    }

    /** Aplica la skin guardada (o la firma si falta). False si no hay skin o es Guest_. */
    private boolean aplicarGuardada(Player player) {
        if (saltarPorGuest(player)) return false;
        SkinData d = skins.get(player.getUniqueId());
        if (d == null) return false;
        if (modo.equals("mineskin") && (d.valor == null || d.valor.isBlank())) {
            generarMineSkin(player);
            return true;
        }
        return aplicarTexturas(player, d);
    }

    private boolean aplicarTexturas(Player player, SkinData d) {
        try {
            PlayerProfile profile = player.getPlayerProfile();
            if (modo.equals("mineskin")) {
                if (d.valor == null || d.valor.isBlank()) return false;
                if (d.firma == null || d.firma.isBlank()) {
                    profile.setProperty(new ProfileProperty("textures", d.valor));
                } else {
                    profile.setProperty(new ProfileProperty("textures", d.valor, d.firma));
                }
            } else {
                profile.setProperty(new ProfileProperty("textures", valorLocal(player.getUniqueId(), d.modelo)));
            }
            player.setPlayerProfile(profile);
            return true;
        } catch (RuntimeException e) {
            getLogger().warning("No se pudo aplicar la skin de " + player.getName() + ": " + e.getMessage());
            return false;
        }
    }

    /** Textures sin firmar para el modo local: la URL del PNG servido por este plugin. */
    private String valorLocal(UUID uuid, String modelo) {
        String url = urlPublica + "/skins/" + uuid + ".png";
        String json;
        if ("slim".equalsIgnoreCase(modelo)) {
            json = "{\"textures\":{\"SKIN\":{\"url\":\"" + url + "\",\"metadata\":{\"model\":\"slim\"}}}}";
        } else {
            json = "{\"textures\":{\"SKIN\":{\"url\":\"" + url + "\"}}}";
        }
        return Base64.getEncoder().encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    // ---------- Registrar un PNG subido ----------

    private File pngDe(UUID uuid) {
        return new File(skinsDir, uuid + ".png");
    }

    private File buscarPngPorNombre(String nombre) {
        File directo = new File(skinsDir, nombre + ".png");
        if (directo.isFile()) return directo;
        File[] files = skinsDir.listFiles();
        if (files != null) {
            for (File f : files) {
                if (f.isFile() && f.getName().equalsIgnoreCase(nombre + ".png")) {
                    return f;
                }
            }
        }
        return null;
    }

    /** Null si el PNG vale; si no, el motivo para enseñarlo en el chat. */
    private static String errorPng(byte[] bytes) {
        if (bytes == null || bytes.length == 0) return "el archivo esta vacio";
        if (bytes.length > MAX_PNG_BYTES) return "el PNG es demasiado grande (maximo 1 MB)";
        BufferedImage img;
        try {
            img = ImageIO.read(new ByteArrayInputStream(bytes));
        } catch (IOException e) {
            return "no se pudo leer la imagen";
        }
        if (img == null) return "eso no es una imagen PNG (pega el enlace DIRECTO al .png)";
        if (img.getWidth() != 64 || (img.getHeight() != 64 && img.getHeight() != 32)) {
            return "formato no valido: usa una plantilla Minecraft de 64x64 (o 64x32 antigua), y la tuya es "
                    + img.getWidth() + "x" + img.getHeight();
        }
        return null;
    }

    private SkinData registrar(Player player, byte[] pngBytes, String origen) throws IOException {
        Files.write(pngDe(player.getUniqueId()).toPath(), pngBytes);
        SkinData d = skins.computeIfAbsent(player.getUniqueId(), id -> new SkinData());
        d.nombre = player.getName();
        d.origen = origen;
        d.valor = null;
        d.firma = null;
        guardarDatos();
        return d;
    }

    private void trasRegistrar(Player player, SkinData d) {
        if (!player.isOnline()) return;
        if (modo.equals("mineskin")) {
            mensaje(player, "Skin guardada. Firmandola con MineSkin para que todos los clientes la acepten...", NamedTextColor.YELLOW);
            generarMineSkin(player);
        } else if (aplicarTexturas(player, d)) {
            mensaje(player, "Skin aplicada: los demas jugadores ya la ven. Si tu sigues viendo la anterior, "
                    + "sal del servidor y vuelve a entrar para refrescar tu modelo.", NamedTextColor.GREEN);
        } else {
            mensaje(player, "Skin guardada, pero no se pudo aplicar ahora. Prueba con /skin aplicar.", NamedTextColor.RED);
        }
    }

    // ---------- MineSkin (modo mineskin): firmar la skin ----------

    private void generarMineSkin(Player player) {
        UUID uuid = player.getUniqueId();
        if (!generando.add(uuid)) return;
        Bukkit.getScheduler().runTaskAsynchronously(this, () -> {
            try {
                File png = pngDe(uuid);
                if (!png.isFile()) throw new IOException("no hay PNG guardado para firmar");
                byte[] bytes = Files.readAllBytes(png.toPath());
                String variante = "slim".equalsIgnoreCase(
                        skins.getOrDefault(uuid, new SkinData()).modelo) ? "slim" : "classic";
                String[] vf = pedirMineSkin(bytes, player.getName(), variante);
                Bukkit.getScheduler().runTask(this, () -> {
                    SkinData d = skins.computeIfAbsent(uuid, id -> new SkinData());
                    d.nombre = player.getName();
                    d.valor = vf[0];
                    d.firma = vf[1];
                    guardarDatos();
                    if (player.isOnline() && aplicarTexturas(player, d)) {
                        mensaje(player, "Skin aplicada y firmada: los demas jugadores ya la ven. "
                                + "Si tu sigues viendo la anterior, reentra en el servidor.", NamedTextColor.GREEN);
                    }
                });
            } catch (Exception e) {
                getLogger().warning("MineSkin no firmo la skin de " + player.getName() + ": " + e.getMessage());
                Bukkit.getScheduler().runTask(this, () -> {
                    if (player.isOnline()) {
                        mensaje(player, "No pude firmar tu skin con MineSkin (revisa la salida a Internet "
                                + "del servidor o la clave API en config.yml). Tu PNG quedo guardado: "
                                + "cambia el modo a 'local' en config.yml y reinicia, o intentalo con /skin aplicar.",
                                NamedTextColor.RED);
                    }
                });
            } finally {
                generando.remove(uuid);
            }
        });
    }

    /** POST /v2/generate (multipart) y devuelve {valor, firma} de skin.texture.data. */
    private String[] pedirMineSkin(byte[] pngBytes, String nombreJugador, String variante) throws Exception {
        String boundary = "IESCraftSkinBoundary" + UUID.randomUUID().toString().replace("-", "");
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        escribirCampo(body, boundary, "file", "skin.png", "image/png", pngBytes);
        escribirCampo(body, boundary, "variant", null, null, variante.getBytes(StandardCharsets.UTF_8));
        escribirCampo(body, boundary, "visibility", null, null, "unlisted".getBytes(StandardCharsets.UTF_8));
        String nombre = nombreJugador.length() > 48 ? nombreJugador.substring(0, 48) : nombreJugador;
        escribirCampo(body, boundary, "name", null, null, nombre.getBytes(StandardCharsets.UTF_8));
        body.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));

        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create("https://api.mineskin.org/v2/generate"))
                .timeout(Duration.ofSeconds(30))
                .header("User-Agent", "IES-Craft-SkinsPersonalizadas/1.0")
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()));
        if (apiKey != null && !apiKey.isBlank()) {
            req.header("Authorization", "Bearer " + apiKey);
        }
        HttpResponse<String> resp = HTTP.send(req.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (resp.statusCode() != 200) {
            throw new IOException("MineSkin ha respondido HTTP " + resp.statusCode() + ": " + recortar(resp.body(), 200));
        }
        String valor = extraerCampo(resp.body(), "value");
        String firma = extraerCampo(resp.body(), "signature");
        if (valor == null || firma == null) {
            throw new IOException("la respuesta de MineSkin no trae valor/firma: " + recortar(resp.body(), 200));
        }
        return new String[]{valor, firma};
    }

    private static void escribirCampo(ByteArrayOutputStream out, String boundary, String campo,
                                      String filename, String contentType, byte[] datos) throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("--").append(boundary).append("\r\n");
        head.append("Content-Disposition: form-data; name=\"").append(campo).append("\"");
        if (filename != null) {
            head.append("; filename=\"").append(filename).append("\"");
        }
        head.append("\r\n");
        if (contentType != null) {
            head.append("Content-Type: ").append(contentType).append("\r\n");
        }
        head.append("\r\n");
        out.write(head.toString().getBytes(StandardCharsets.UTF_8));
        out.write(datos);
        out.write("\r\n".getBytes(StandardCharsets.UTF_8));
    }

    private static String extraerCampo(String json, String campo) {
        if (json == null) return null;
        Matcher m = Pattern.compile("\"" + Pattern.quote(campo) + "\"\\s*:\\s*\"([^\"]+)\"").matcher(json);
        return m.find() ? m.group(1) : null;
    }

    private static String recortar(String texto, int max) {
        if (texto == null) return "";
        String limpio = texto.replaceAll("\\s+", " ").trim();
        return limpio.length() > max ? limpio.substring(0, max) + "..." : limpio;
    }

    // ---------- Modo local: servir los PNG por HTTP ----------

    private void iniciarHttpLocal() {
        try {
            http = HttpServer.create(new InetSocketAddress(puertoLocal), 0);
            http.createContext("/skins/", exchange -> {
                try {
                    String path = exchange.getRequestURI().getPath();
                    String filename = path.substring("/skins/".length());
                    if (!filename.matches("[A-Za-z0-9-]+\\.png")) {
                        responderTexto(exchange, 404, "no encontrada");
                        return;
                    }
                    File f = new File(skinsDir, filename);
                    if (!f.isFile()
                            || !f.getCanonicalPath().startsWith(skinsDir.getCanonicalPath() + File.separator)) {
                        responderTexto(exchange, 404, "no encontrada");
                        return;
                    }
                    byte[] bytes = Files.readAllBytes(f.toPath());
                    exchange.getResponseHeaders().set("Content-Type", "image/png");
                    exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
                    exchange.getResponseHeaders().set("Cache-Control", "public, max-age=3600");
                    exchange.sendResponseHeaders(200, bytes.length);
                    try (OutputStream os = exchange.getResponseBody()) {
                        os.write(bytes);
                    }
                } catch (IOException e) {
                    try {
                        responderTexto(exchange, 500, "error");
                    } catch (IOException ignored) {
                        // La cabecera ya pudo haberse enviado.
                    }
                } finally {
                    exchange.close();
                }
            });
            http.setExecutor(Executors.newCachedThreadPool());
            http.start();
            getLogger().info("HTTP local de skins en el puerto " + puertoLocal + " (url-publica: " + urlPublica + ").");
        } catch (IOException e) {
            http = null;
            getLogger().warning("No se pudo abrir el HTTP local de skins (puerto " + puertoLocal + "): "
                    + e.getMessage() + ". En modo local las skins no se podran descargar.");
        }
    }

    private void responderTexto(com.sun.net.httpserver.HttpExchange exchange, int codigo, String texto)
            throws IOException {
        byte[] bytes = texto.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "text/plain; charset=UTF-8");
        exchange.sendResponseHeaders(codigo, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    // ---------- Comando /skin ----------

    private static void mensaje(Player player, String texto, NamedTextColor color) {
        player.sendMessage(Component.text(texto, color));
    }

    private void info(Player player) {
        SkinData d = skins.get(player.getUniqueId());
        if (saltarPorGuest(player)) {
            mensaje(player, "Tu navegacion entra como perfil Guest_... y este plugin no guarda skins "
                    + "de invitados (la zona Guest_ esta quitada). Entra con tu nombre de usuario real "
                    + "y podras usar /skin.", NamedTextColor.YELLOW);
            return;
        }
        if (d != null) {
            mensaje(player, "Tu skin personalizada esta guardada (modelo " + d.modelo
                    + (d.origen == null || d.origen.isBlank() ? "" : ", origen: " + d.origen) + ").", NamedTextColor.GREEN);
        } else {
            mensaje(player, "Todavia no tienes skin personalizada en este servidor. "
                    + "Se ve tu skin por defecto.", NamedTextColor.YELLOW);
        }
        mensaje(player, "Sube tu PNG (plantilla Minecraft 64x64 o 64x32) de una de estas dos formas:", NamedTextColor.GOLD);
        mensaje(player, "1) Copia el PNG en el PC servidor a plugins/SkinsPersonalizadas/skins/"
                + player.getName() + ".png y escribe /skin aplicar", NamedTextColor.WHITE);
        mensaje(player, "2) O pega la URL directa al PNG en el chat: /skin <url-del-png>", NamedTextColor.WHITE);
        mensaje(player, "/skin modelo clasico|slim  -  tu modelo de brazos.  /skin quitar  -  volver a la skin por defecto.", NamedTextColor.GRAY);
        if (modo.equals("local")) {
            mensaje(player, "Modo local: los demas jugadores descargan tu skin de " + urlPublica
                    + " (config.yml: debe ser la IP del PC servidor en tu LAN, no 127.0.0.1).", NamedTextColor.GRAY);
        } else {
            mensaje(player, "Modo mineskin: tu skin va firmada por MineSkin y se reaplica sola en cada entrada.", NamedTextColor.GRAY);
        }
    }

    private void comandoAplicar(Player player) {
        if (saltarPorGuest(player)) {
            mensaje(player, "Este plugin no guarda skins de perfiles Guest_... Entra con tu nombre real y usa /skin aplicar.", NamedTextColor.YELLOW);
            return;
        }
        File porNombre = buscarPngPorNombre(player.getName());
        if (porNombre != null) {
            try {
                byte[] bytes = Files.readAllBytes(porNombre.toPath());
                String error = errorPng(bytes);
                if (error != null) {
                    mensaje(player, "Tu " + porNombre.getName() + " no vale: " + error + ".", NamedTextColor.RED);
                    return;
                }
                SkinData d = registrar(player, bytes, "carpeta skins/" + porNombre.getName());
                trasRegistrar(player, d);
                return;
            } catch (IOException e) {
                mensaje(player, "No pude leer " + porNombre.getName() + ": " + e.getMessage(), NamedTextColor.RED);
                return;
            }
        }
        SkinData d = skins.get(player.getUniqueId());
        if (d != null) {
            if (aplicarGuardada(player)) {
                mensaje(player, "Tu skin guardada se ha aplicado (si no la ves en ti, reentra en el servidor).", NamedTextColor.GREEN);
            } else {
                mensaje(player, "No se pudo aplicar tu skin guardada.", NamedTextColor.RED);
            }
            return;
        }
        mensaje(player, "No encuentro ningun PNG tuyo. Copia tu skin como skins/" + player.getName()
                + ".png en el PC servidor y escribe /skin aplicar, o pega /skin <url-del-png>.", NamedTextColor.YELLOW);
    }

    private void comandoSubirUrl(Player player, String url) {
        if (saltarPorGuest(player)) {
            mensaje(player, "Este plugin no guarda skins de perfiles Guest_... Entra con tu nombre real y pega la URL.", NamedTextColor.YELLOW);
            return;
        }
        URI uri;
        try {
            uri = URI.create(url.trim());
        } catch (IllegalArgumentException e) {
            mensaje(player, "Esa no parece una URL valida.", NamedTextColor.RED);
            return;
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) {
            mensaje(player, "La URL debe empezar por http:// o https:// y apuntar DIRECTAMENTE al PNG.", NamedTextColor.RED);
            return;
        }
        mensaje(player, "Descargando tu skin desde esa URL...", NamedTextColor.YELLOW);
        Bukkit.getScheduler().runTaskAsynchronously(this, () -> {
            try {
                HttpRequest req = HttpRequest.newBuilder(uri)
                        .timeout(Duration.ofSeconds(15))
                        .header("User-Agent", "IES-Craft-SkinsPersonalizadas/1.0")
                        .GET()
                        .build();
                HttpResponse<byte[]> resp = HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
                if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                    throw new IOException("la URL respondio HTTP " + resp.statusCode());
                }
                String error = errorPng(resp.body());
                if (error != null) {
                    Bukkit.getScheduler().runTask(this, () -> {
                        if (player.isOnline()) {
                            mensaje(player, "No pude usar esa imagen: " + error + ".", NamedTextColor.RED);
                        }
                    });
                    return;
                }
                SkinData d = registrar(player, resp.body(), "url " + url);
                Bukkit.getScheduler().runTask(this, () -> trasRegistrar(player, d));
            } catch (Exception e) {
                Bukkit.getScheduler().runTask(this, () -> {
                    if (player.isOnline()) {
                        mensaje(player, "No pude descargar la skin de esa URL: " + e.getMessage()
                                + ". Comprueba que sea el enlace directo al PNG.", NamedTextColor.RED);
                    }
                });
            }
        });
    }

    private void comandoQuitar(Player player) {
        skins.remove(player.getUniqueId());
        try {
            Files.deleteIfExists(pngDe(player.getUniqueId()).toPath());
        } catch (IOException ignored) {
            // Si el PNG no se pudo borrar, al menos ya no esta registrado.
        }
        guardarDatos();
        try {
            PlayerProfile profile = player.getPlayerProfile();
            profile.removeProperty("textures");
            player.setPlayerProfile(profile);
        } catch (RuntimeException ignored) {
            // Sin texturas propias el perfil vuelve a la skin por defecto.
        }
        mensaje(player, "Skin personalizada quitada: vuelves a tu skin por defecto.", NamedTextColor.GREEN);
    }

    private void comandoModelo(Player player, String raw) {
        String modelo = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT).replace("á", "a");
        if (modelo.equals("classic")) modelo = "clasico";
        if (!modelo.equals("clasico") && !modelo.equals("slim")) {
            mensaje(player, "Uso: /skin modelo clasico  o  /skin modelo slim", NamedTextColor.RED);
            return;
        }
        SkinData d = skins.get(player.getUniqueId());
        if (d == null) {
            mensaje(player, "Primero sube tu skin (/skin aplicar o /skin <url-del-png>); luego elige el modelo.", NamedTextColor.YELLOW);
            return;
        }
        d.modelo = modelo;
        if (modo.equals("mineskin")) {
            d.valor = null;
            d.firma = null;
        }
        guardarDatos();
        if (aplicarGuardada(player)) {
            mensaje(player, "Modelo cambiado a " + modelo + ". Si no lo notas en ti, reentra en el servidor.", NamedTextColor.GREEN);
        }
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!(sender instanceof Player player)) {
            sender.sendMessage("El comando /skin se usa dentro del juego (los jugadores suben su PNG desde el chat o la carpeta del servidor).");
            return true;
        }
        if (!player.hasPermission("skins.usar")) {
            mensaje(player, "No tienes permiso para usar /skin.", NamedTextColor.RED);
            return true;
        }
        if (args.length == 0) {
            info(player);
            return true;
        }
        String sub = args[0].toLowerCase(Locale.ROOT);
        switch (sub) {
            case "aplicar" -> comandoAplicar(player);
            case "quitar", "borrar" -> comandoQuitar(player);
            case "modelo" -> {
                if (args.length < 2) {
                    mensaje(player, "Uso: /skin modelo clasico  o  /skin modelo slim", NamedTextColor.RED);
                } else {
                    comandoModelo(player, args[1]);
                }
            }
            case "info", "estado", "ayuda" -> info(player);
            default -> {
                if (sub.startsWith("http://") || sub.startsWith("https://")) {
                    comandoSubirUrl(player, args[0]);
                } else {
                    info(player);
                }
            }
        }
        return true;
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        List<String> out = new ArrayList<>();
        if (args.length == 1) {
            String prefix = args[0].toLowerCase(Locale.ROOT);
            for (String opcion : new String[]{"aplicar", "quitar", "info", "modelo"}) {
                if (opcion.startsWith(prefix)) out.add(opcion);
            }
        } else if (args.length == 2 && args[0].equalsIgnoreCase("modelo")) {
            String prefix = args[1].toLowerCase(Locale.ROOT);
            for (String opcion : new String[]{"clasico", "slim"}) {
                if (opcion.startsWith(prefix)) out.add(opcion);
            }
        }
        return out;
    }
}
