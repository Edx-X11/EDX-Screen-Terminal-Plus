package net.edx.screenterminal.client;

import com.mojang.blaze3d.platform.InputConstants;
import net.edx.screenterminal.core.ModConfig;
import net.edx.screenterminal.core.Upnp;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import org.lwjgl.glfw.GLFW;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * E_DX SCREEN TERMINAL PLUS for Fabric.
 * <ul>
 *   <li>J opens the Server Terminal: log in to your panel and run the server from in-game.</li>
 *   <li>"Host for friends" on the singleplayer pause menu opens the world and asks the router to
 *       forward the port, then shows the address to give your friends.</li>
 * </ul>
 */
public final class EdxTerminalClient implements ClientModInitializer {
    public static final String MOD_ID = "edx-screen-terminal";
    public static final Logger LOG = LoggerFactory.getLogger("EDX Screen Terminal");

    private static ModConfig config;
    private static final Upnp UPNP = new Upnp();
    private static KeyMapping openKey;

    public static ModConfig config() {
        return config;
    }

    public static Upnp upnp() {
        return UPNP;
    }

    @Override
    public void onInitializeClient() {
        config = ModConfig.load(FabricLoader.getInstance().getConfigDir().resolve("edx-screen-terminal.json"));

        KeyMapping.Category category = KeyMapping.Category.register(Identifier.fromNamespaceAndPath("edx_screen_terminal", "main"));
        openKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.edx_screen_terminal.open", InputConstants.Type.KEYSYM, GLFW.GLFW_KEY_J, category));

        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            while (openKey.consumeClick()) {
                client.setScreen(new TerminalScreen(client.gui.screen()));
            }
        });

        // "Host for friends" on the pause menu of a singleplayer world
        ScreenEvents.AFTER_INIT.register((client, screen, width, height) -> {
            if (screen instanceof PauseScreen && client.hasSingleplayerServer()) {
                Screens.getWidgets(screen).add(Button.builder(Component.translatable("edx_screen_terminal.host.button"),
                        b -> client.setScreen(new HostScreen(screen))).bounds(4, 4, 120, 20).build());
            }
        });

        // Remove the router forward when the world closes or the game quits
        ServerLifecycleEvents.SERVER_STOPPING.register(server -> {
            if (UPNP.hasMappings()) {
                Thread t = new Thread(UPNP::unmapAll, "EDX-Terminal-UPnP-close");
                t.setDaemon(true);
                t.start();
            }
            HostScreen.forgetSharing();
        });
        ClientLifecycleEvents.CLIENT_STOPPING.register(client -> UPNP.unmapAll());
        LOG.info("Ready. Press J for the Server Terminal.");
    }

    /** Runs blocking work off the render thread, then hands the result back to it. */
    public static void background(String name, Runnable task) {
        Thread t = new Thread(() -> {
            try {
                task.run();
            } catch (RuntimeException e) {
                LOG.warn("{} failed", name, e);
            }
        }, "EDX-Terminal-" + name);
        t.setDaemon(true);
        t.start();
    }

    public static void onMain(Runnable r) {
        Minecraft.getInstance().execute(r);
    }
}
