package net.edx.screenterminal.core;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonParseException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * config/edx-screen-terminal.json. Holds the panel address, the trusted certificate fingerprint,
 * the user name and the session token. The password is never saved.
 */
public final class ModConfig {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();

    public String panelAddress = "";
    public String username = "";
    public String sessionToken = "";
    public String trustedFingerprint = "";
    public int hostPort = 25565;
    public boolean hostUseUpnp = true;
    public boolean hostAllowCheats = false;

    private transient Path file;

    public static ModConfig load(Path file) {
        ModConfig c = null;
        try {
            if (Files.isRegularFile(file)) c = GSON.fromJson(new String(Files.readAllBytes(file), StandardCharsets.UTF_8), ModConfig.class);
        } catch (IOException | JsonParseException e) {
            c = null; // a broken file starts fresh
        }
        if (c == null) c = new ModConfig();
        c.file = file;
        c.clean();
        return c;
    }

    private void clean() {
        if (panelAddress == null) panelAddress = "";
        if (username == null) username = "";
        if (sessionToken == null) sessionToken = "";
        if (trustedFingerprint == null) trustedFingerprint = "";
        if (hostPort < 1024 || hostPort > 65535) hostPort = 25565;
    }

    public synchronized void save() {
        if (file == null) return;
        clean();
        try {
            Files.createDirectories(file.getParent());
            Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
            Files.write(tmp, GSON.toJson(this).getBytes(StandardCharsets.UTF_8));
            try {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException ignored) {
            // can't save settings; the mod still works for this session
        }
    }

    /** Checks a port typed by the player. Returns an error message, or null if it's fine. */
    public static String checkPort(String text) {
        int p;
        try {
            p = Integer.parseInt(text.trim());
        } catch (NumberFormatException e) {
            return "The port must be a number.";
        }
        if (p < 1024 || p > 65535) return "Pick a port from 1024 to 65535 (25565 is Minecraft's usual one).";
        return null;
    }
}
