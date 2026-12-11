package net.edx.screenterminal.core;

import java.nio.file.Path;

/**
 * State shared by every Minecraft version and loader: the settings, the router helper, what is
 * currently shared with friends, and background threads. Plain Java 8, no Minecraft code.
 */
public final class EdxTerminal {
    private EdxTerminal() {
    }

    public static final String MOD_ID = "edx_screen_terminal";
    private static volatile ModConfig config = new ModConfig();
    private static final Upnp UPNP = new Upnp();

    // What "Host for friends" opened, so the page can show it again
    public static volatile String sharedLan;
    public static volatile String sharedPublic;
    public static volatile int sharedPort;
    public static volatile String routerNote;
    private static volatile boolean hookAdded;

    /** Loads config/edx-screen-terminal.json. Called once by the loader entry point. */
    public static void init(Path configDir) {
        config = ModConfig.load(configDir.resolve("edx-screen-terminal.json"));
        if (!hookAdded) {
            hookAdded = true;
            // Remove the router forward if the game quits while a world is shared
            Runtime.getRuntime().addShutdownHook(new Thread(new Runnable() {
                @Override
                public void run() {
                    UPNP.unmapAll();
                }
            }, "EDX-Terminal-UPnP-exit"));
        }
        log("Ready. Press J for the Server Terminal.");
    }

    public static ModConfig config() {
        return config;
    }

    public static Upnp upnp() {
        return UPNP;
    }

    public static boolean sharing() {
        return sharedPort > 0;
    }

    /** Called every client tick: when the shared world closes, stop sharing it. */
    public static void worldTick(boolean worldOpen) {
        if (!worldOpen && sharing()) {
            forgetSharing();
            if (UPNP.hasMappings()) background("UPnP-close", new Runnable() {
                @Override
                public void run() {
                    UPNP.unmapAll();
                }
            });
        }
    }

    public static void forgetSharing() {
        sharedLan = null;
        sharedPublic = null;
        sharedPort = 0;
        routerNote = null;
    }

    public static void log(String msg) {
        System.out.println("[EDX Screen Terminal] " + msg);
    }

    /** Runs blocking work (network) off the game's render thread. */
    public static void background(final String name, final Runnable task) {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    task.run();
                } catch (RuntimeException e) {
                    log(name + " failed: " + e);
                }
            }
        }, "EDX-Terminal-" + name);
        t.setDaemon(true);
        t.start();
    }
}
