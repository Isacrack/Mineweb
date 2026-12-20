package es.iescraft.nombrevisible;

import io.papermc.paper.event.player.AsyncChatEvent;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.TextComponent;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer;
import net.kyori.adventure.title.Title;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.server.ServerCommandEvent;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scoreboard.Scoreboard;
import org.bukkit.scoreboard.Team;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Locale;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * NombreVisible (IES Craft, servidor 26.2).
 *
 * Al entrar por primera vez pregunta por el chat que nombre quieres mostrar a
 * todos. Ese nombre se guarda por UUID y se aplica en:
 *  - el chat (remitente),
 *  - la lista de jugadores (Tab) y displayName del jugador,
 *  - sobre la cabeza (prefijo del equipo de scoreboard),
 *  - los mensajes de entrada, salida y muerte.
 *
 * El nombre de usuario de la cuenta no puede cambiarlo un servidor de
 * Minecraft: por eso sobre la cabeza se ve "<nombre elegido> <usuario>".
 * Se cambia cuando quieras con /nombre <texto> (y /nombre <jugador> <texto>
 * si tienes el permiso nombrevisible.admin).
 */
public final class NombreVisiblePlugin extends JavaPlugin implements Listener, CommandExecutor, TabCompleter {

    private final Map<UUID, String> nombres = new ConcurrentHashMap<>();
    private final Set<UUID> pendientes = ConcurrentHashMap.newKeySet();
    private File datosFile;
    private int maxLen = 20;
    private boolean ocultarGuest = true;
    private boolean comandosConNombre = true;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        maxLen = Math.max(3, Math.min(24, getConfig().getInt("longitud-maxima", 20)));
        ocultarGuest = getConfig().getBoolean("ocultar-usuarios-guest", true);
        comandosConNombre = getConfig().getBoolean("comandos-con-nombre-visible", true);
        datosFile = new File(getDataFolder(), "nombres.yml");
        cargarDatos();
        if (getCommand("nombre") != null) {
            getCommand("nombre").setExecutor(this);
            getCommand("nombre").setTabCompleter(this);
        }
        Bukkit.getPluginManager().registerEvents(this, this);
        getLogger().info("NombreVisible activado (" + nombres.size() + " nombres guardados).");
    }

    @Override
    public void onDisable() {
        guardarDatos();
    }

    // ---------- Persistencia ----------

    private void cargarDatos() {
        if (!datosFile.exists()) return;
        YamlConfiguration yaml = YamlConfiguration.loadConfiguration(datosFile);
        for (String key : yaml.getKeys(false)) {
            String name = yaml.getString(key);
            if (name == null || name.isBlank()) continue;
            try {
                nombres.put(UUID.fromString(key), name);
            } catch (IllegalArgumentException ignored) {
                // Clave no-UUID en el archivo de datos: se ignora.
            }
        }
    }

    private void guardarDatos() {
        if (datosFile == null) return;
        YamlConfiguration yaml = new YamlConfiguration();
        nombres.forEach((uuid, name) -> yaml.set(uuid.toString(), name));
        try {
            yaml.save(datosFile);
        } catch (IOException e) {
            getLogger().warning("No se pudo guardar nombres.yml: " + e.getMessage());
        }
    }

    // ---------- Entrada / salida / muerte ----------

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        String nombre = nombres.get(player.getUniqueId());
        if (nombre != null) {
            aplicar(player, nombre);
            event.joinMessage(Component.text(nombre, NamedTextColor.GOLD)
                    .append(Component.text(" ha entrado en el servidor")));
        } else {
            event.joinMessage(Component.text(nombreMostrado(player) + " ha entrado en el servidor"));
            if (ocultarGuest && esGuest(player.getName())) {
                aplicarInvitado(player);
            }
            if (getConfig().getBoolean("pedir-al-entrar", true)
                    && player.hasPermission("nombrevisible.usar")) {
                pendientes.add(player.getUniqueId());
                // Un pelin tarde, para que el cliente ya este dentro del mundo.
                Bukkit.getScheduler().runTaskLater(this, () -> {
                    if (player.isOnline() && pendientes.contains(player.getUniqueId())) {
                        enviarPrompt(player);
                    }
                }, 40L);
            }
        }
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        pendientes.remove(event.getPlayer().getUniqueId());
        String nombre = nombres.get(event.getPlayer().getUniqueId());
        if (nombre != null) {
            event.quitMessage(Component.text(nombre, NamedTextColor.GOLD)
                    .append(Component.text(" ha salido del servidor")));
        } else if (ocultarGuest && esGuest(event.getPlayer().getName())) {
            event.quitMessage(Component.text("Jugador ha salido del servidor"));
        }
    }

    @EventHandler
    public void onDeath(PlayerDeathEvent event) {
        String nombre = nombres.get(event.getPlayer().getUniqueId());
        String visible;
        if (nombre != null) {
            visible = nombre;
        } else if (ocultarGuest && esGuest(event.getPlayer().getName())) {
            visible = "Jugador";
        } else {
            return;
        }
        Component original = event.deathMessage();
        if (original == null) return;
        event.deathMessage(reemplazarTexto(original, event.getPlayer().getName(), visible));
    }

    /** Sustituye un texto dentro de un Component (para el mensaje de muerte). */
    private Component reemplazarTexto(Component comp, String objetivo, String reemplazo) {
        Component salida = comp;
        if (comp instanceof TextComponent texto && texto.content().contains(objetivo)) {
            salida = texto.content(texto.content().replace(objetivo, reemplazo));
        }
        if (!comp.children().isEmpty()) {
            List<Component> hijos = new ArrayList<>();
            for (Component hijo : comp.children()) hijos.add(reemplazarTexto(hijo, objetivo, reemplazo));
            salida = salida.children(hijos);
        }
        return salida;
    }

    // ---------- Chat: pregunta al entrar + remitente con el nombre ----------

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onChatPregunta(AsyncChatEvent event) {
        Player player = event.getPlayer();
        if (!pendientes.contains(player.getUniqueId())) return;
        // Esta primera respuesta no se publica: es el nombre elegido.
        event.setCancelled(true);
        String raw = PlainTextComponentSerializer.plainText().serialize(event.message());
        Bukkit.getScheduler().runTask(this, () -> {
            if (!player.isOnline()) {
                pendientes.remove(player.getUniqueId());
                return;
            }
            if (procesarNombre(player, raw, player)) {
                pendientes.remove(player.getUniqueId());
            }
            // Si no vale (vacio, muy largo o duplicado) sigue pendiente y se le dice por que.
        });
    }

    @EventHandler(priority = EventPriority.NORMAL)
    public void onChatRender(AsyncChatEvent event) {
        event.renderer((source, sourceDisplayName, message, viewer) -> {
            Component quien = Component.text(nombreMostrado(source));
            return quien.append(Component.text(": ")).append(message);
        });
    }

    // ---------- Aplicar el nombre en todas partes ----------

    private static boolean esGuest(String name) {
        return name != null && name.length() >= 6 && name.regionMatches(true, 0, "Guest_", 0, 6);
    }

    /**
     * Nombre a enseñar de un jugador: su nombre elegido si lo tiene; si es un
     * usuario automatico Guest_... y hay que ocultarlo, "Jugador" (que el
     * Guest_... no salga: un servidor no puede renombrar la cuenta del cliente,
     * pero si puede dejar de mostrar ese nombre en chat, Tab y mensajes).
     */
    private String nombreMostrado(Player player) {
        String saved = nombres.get(player.getUniqueId());
        if (saved != null) return saved;
        if (ocultarGuest && esGuest(player.getName())) return "Jugador";
        return player.getName();
    }

    private Team equipoDe(Player player) {
        Scoreboard sb = Bukkit.getScoreboardManager().getMainScoreboard();
        String teamName = "nv" + player.getUniqueId().toString().replace("-", "").substring(0, 12);
        Team team = sb.getTeam(teamName);
        if (team == null) team = sb.registerNewTeam(teamName);
        return team;
    }

    private void aplicar(Player player, String nombre) {
        Component comp = Component.text(nombre);
        player.displayName(comp);
        player.playerListName(comp);
        Team team = equipoDe(player);
        // Sobre la cabeza: prefijo del equipo (el usuario no se puede cambiar).
        // En usuarios Guest_... la etiqueta se oculta a proposito, para que el
        // nombre automatico Guest_... no salga sobre la cabeza: el nombre
        // elegido se ve en el chat, la lista Tab y los mensajes del servidor.
        if (ocultarGuest && esGuest(player.getName())) {
            team.setOption(Team.Option.NAME_TAG_VISIBILITY, Team.OptionStatus.NEVER);
        } else {
            team.setOption(Team.Option.NAME_TAG_VISIBILITY, Team.OptionStatus.ALWAYS);
            team.prefix(Component.text(nombre + " ", NamedTextColor.GOLD));
        }
        team.addEntry(player.getName());
    }

    /** Usuario Guest_... aun sin nombre elegido: como "Jugador" y sin etiqueta Guest_... */
    private void aplicarInvitado(Player player) {
        Component comp = Component.text(nombreMostrado(player));
        player.displayName(comp);
        player.playerListName(comp);
        Team team = equipoDe(player);
        team.setOption(Team.Option.NAME_TAG_VISIBILITY, Team.OptionStatus.NEVER);
        team.addEntry(player.getName());
    }

    private void enviarPrompt(Player player) {
        player.sendMessage(Component.text(
                "Antes de entrar: ¿qué nombre quieres mostrar a todos? ",
                NamedTextColor.YELLOW));
        player.sendMessage(Component.text(
                "Escríbelo en el chat (por ejemplo, tu apodo). Saldrá en el chat, en la lista (Tab), sobre tu cabeza y en los mensajes del servidor. Puedes cambiarlo luego con /nombre <texto>.",
                NamedTextColor.GRAY));
        player.showTitle(Title.title(
                Component.text("Tu nombre visible", NamedTextColor.GOLD),
                Component.text("Escríbelo en el chat")));
    }

    // ---------- Nombrar / renombrar ----------

    private String sanitizar(String raw) {
        if (raw == null) return "";
        String limpio = raw.replace("§", "").replace("&", "")
                .replaceAll("[\\p{Cntrl}]", " ")
                .trim()
                .replaceAll("\\s+", " ");
        return limpio;
    }

    /**
     * Valida y aplica un nombre. Devuelve true si se aplico.
     * Los avisos van a {@code feedback}.
     */
    private boolean procesarNombre(Player objetivo, String raw, CommandSender feedback) {
        String nombre = sanitizar(raw);
        if (nombre.isEmpty()) {
            feedback.sendMessage(Component.text("El nombre no puede estar vacío. Escríbelo otra vez.", NamedTextColor.RED));
            return false;
        }
        if (nombre.codePointCount(0, nombre.length()) > maxLen) {
            feedback.sendMessage(Component.text("Ese nombre es demasiado largo (máximo " + maxLen + " caracteres).", NamedTextColor.RED));
            return false;
        }
        for (Map.Entry<UUID, String> e : nombres.entrySet()) {
            if (!e.getKey().equals(objetivo.getUniqueId()) && e.getValue().equalsIgnoreCase(nombre)) {
                feedback.sendMessage(Component.text("Ese nombre ya lo está usando otra persona. Elige otro.", NamedTextColor.RED));
                return false;
            }
        }
        nombres.put(objetivo.getUniqueId(), nombre);
        guardarDatos();
        aplicar(objetivo, nombre);
        feedback.sendMessage(Component.text("Tu nombre visible es ahora: ", NamedTextColor.GREEN)
                .append(Component.text(nombre, NamedTextColor.GOLD)));
        if (!feedback.equals(objetivo)) {
            objetivo.sendMessage(Component.text("Tu nombre visible es ahora: ", NamedTextColor.GREEN)
                    .append(Component.text(nombre, NamedTextColor.GOLD)));
        }
        return true;
    }

    // ---------- Comandos con tu nombre elegido (/tp Isacrack, /op Isacrack...) ----------
    //
    // Los comandos de jugador del servidor se escriben con el nombre de la
    // cuenta (p. ej. un Guest_321945), pero todo el mundo conoce al jugador
    // por su nombre elegido (Isacrack). Aqui se traducen los dos primeros
    // argumentos de los comandos que apuntan a un jugador cuando coinciden
    // con un nombre elegido, para que valga /tp Isacrack tanto en el chat
    // del jugador como en la consola del servidor.

    private static final Set<String> COMANDOS_CON_JUGADOR = Set.of(
            "tp", "teleport", "give", "gamemode", "gm", "op", "deop", "kick", "ban",
            "pardon", "tell", "msg", "whisper", "w", "kill", "clear", "effect",
            "enchant", "title", "whitelist");

    /** Usuario de la cuenta de quien eligio ese nombre visible (en linea o guardado); null si nadie. */
    private String usuarioDeNombreVisible(String texto) {
        for (Player p : Bukkit.getOnlinePlayers()) {
            String elegido = nombres.get(p.getUniqueId());
            if (elegido != null && elegido.equalsIgnoreCase(texto)) return p.getName();
        }
        for (Map.Entry<UUID, String> e : nombres.entrySet()) {
            if (e.getValue().equalsIgnoreCase(texto)) {
                String usuario = Bukkit.getOfflinePlayer(e.getKey()).getName();
                if (usuario != null) return usuario;
            }
        }
        return null;
    }

    /** Devuelve el comando (sin la barra inicial) con los nombres elegidos ya traducidos a usuario. */
    private String resolverNombresEnComando(String sinBarra) {
        if (!comandosConNombre || sinBarra == null || sinBarra.isBlank()) return sinBarra;
        String[] tokens = sinBarra.trim().split("\\s+");
        if (tokens.length < 2) return sinBarra;
        String etiqueta = tokens[0];
        int dosPuntos = etiqueta.lastIndexOf(':');
        if (dosPuntos >= 0) etiqueta = etiqueta.substring(dosPuntos + 1);
        if (!COMANDOS_CON_JUGADOR.contains(etiqueta.toLowerCase(Locale.ROOT))) return sinBarra;
        boolean cambio = false;
        // Solo los dos primeros argumentos: ahi va el jugador objetivo en
        // /tp <jugador>, /gamemode <modo> <jugador>, /tell <jugador>... Asi
        // no se toca el resto del comando (motivos, mensajes, objetos...).
        for (int i = 1; i < Math.min(3, tokens.length); i++) {
            String usuario = usuarioDeNombreVisible(tokens[i]);
            if (usuario != null && !usuario.equals(tokens[i])) {
                tokens[i] = usuario;
                cambio = true;
            }
        }
        return cambio ? String.join(" ", tokens) : sinBarra;
    }

    @EventHandler(priority = EventPriority.NORMAL, ignoreCancelled = true)
    public void onComandoJugador(PlayerCommandPreprocessEvent event) {
        String mensaje = event.getMessage();
        if (mensaje == null || !mensaje.startsWith("/")) return;
        String sinBarra = mensaje.substring(1);
        String resuelto = resolverNombresEnComando(sinBarra);
        if (!resuelto.equals(sinBarra)) {
            event.setMessage("/" + resuelto);
        }
    }

    @EventHandler(priority = EventPriority.NORMAL, ignoreCancelled = true)
    public void onComandoConsola(ServerCommandEvent event) {
        String comando = event.getCommand();
        String resuelto = resolverNombresEnComando(comando);
        if (!resuelto.equals(comando)) {
            event.setCommand(resuelto);
        }
    }

    // ---------- Comando /nombre ----------

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (args.length == 0) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("Uso: /" + label + " <jugador> <texto>");
                return true;
            }
            String actual = nombres.get(player.getUniqueId());
            if (actual != null) {
                player.sendMessage(Component.text("Tu nombre visible es: ", NamedTextColor.GREEN)
                        .append(Component.text(actual, NamedTextColor.GOLD))
                        .append(Component.text(". Cámbialo con /" + label + " <texto>")));
            } else {
                pendientes.add(player.getUniqueId());
                enviarPrompt(player);
            }
            return true;
        }
        if (args.length == 1) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("Uso: /" + label + " <jugador> <texto>");
                return true;
            }
            String raw = args[0];
            if (procesarNombre(player, raw, player)) {
                pendientes.remove(player.getUniqueId());
            }
            return true;
        }
        // Dos o mas palabras: /nombre <jugador> <texto...> (administracion)
        if (!sender.hasPermission("nombrevisible.admin")) {
            sender.sendMessage(Component.text("Cambiar el nombre de otro jugador requiere el permiso nombrevisible.admin.", NamedTextColor.RED));
            return true;
        }
        Player objetivo = buscarJugador(args[0]);
        if (objetivo == null) {
            sender.sendMessage(Component.text("No encuentro a ese jugador en linea (primero va su nombre de usuario).", NamedTextColor.RED));
            return true;
        }
        String raw = String.join(" ", java.util.Arrays.copyOfRange(args, 1, args.length));
        procesarNombre(objetivo, raw, sender);
        return true;
    }

    private Player buscarJugador(String arg) {
        Player porUsuario = Bukkit.getPlayerExact(arg);
        if (porUsuario != null) return porUsuario;
        for (Player p : Bukkit.getOnlinePlayers()) {
            String visible = nombres.get(p.getUniqueId());
            if (visible != null && visible.equalsIgnoreCase(arg)) return p;
            if (p.getName().equalsIgnoreCase(arg)) return p;
        }
        return null;
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        List<String> out = new ArrayList<>();
        if (args.length == 1 && sender.hasPermission("nombrevisible.admin")) {
            for (Player p : Bukkit.getOnlinePlayers()) out.add(p.getName());
        }
        return out;
    }
}
