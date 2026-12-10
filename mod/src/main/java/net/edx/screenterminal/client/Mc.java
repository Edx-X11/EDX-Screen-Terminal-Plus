package net.edx.screenterminal.client;

import com.mojang.blaze3d.platform.InputConstants;
import net.edx.screenterminal.core.EdxTerminal;
import net.edx.screenterminal.ui.Host;
import net.edx.screenterminal.ui.HostPage;
import net.edx.screenterminal.ui.Keys;
import net.edx.screenterminal.ui.Page;
import net.edx.screenterminal.ui.TerminalPage;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
//#if MC < 1.19
import net.minecraft.network.chat.TextComponent;
import net.minecraft.network.chat.TranslatableComponent;
//#endif
//#if MC >= 1.21.11
import net.minecraft.resources.Identifier;
//#elif MC >= 1.21.9
import net.minecraft.resources.ResourceLocation;
//#endif

/** The few Minecraft calls the mod makes, written once per Minecraft version. */
public final class Mc {
    private Mc() {
    }

    public static final String KEY_NAME = "key.edx_screen_terminal.open";
    public static final String KEY_CATEGORY = "key.category.edx_screen_terminal.main";

    public static Component literal(String s) {
        //#if MC >= 1.19
        return Component.literal(s);
        //#else
        return new TextComponent(s);
        //#endif
    }

    public static Component translatable(String key) {
        //#if MC >= 1.19
        return Component.translatable(key);
        //#else
        return new TranslatableComponent(key);
        //#endif
    }

    public static Screen currentScreen() {
        //#if MC >= 26.2
        return Minecraft.getInstance().gui.screen();
        //#else
        return Minecraft.getInstance().screen;
        //#endif
    }

    public static void setScreen(Screen s) {
        //#if MC >= 26.2
        Minecraft.getInstance().gui.setScreen(s);
        //#else
        Minecraft.getInstance().setScreen(s);
        //#endif
    }

    public static boolean worldOpen() {
        Minecraft mc = Minecraft.getInstance();
        return mc.hasSingleplayerServer() && mc.getSingleplayerServer() != null;
    }

    public static McScreen openTerminal() {
        McScreen s = new McScreen(currentScreen(), new McScreen.PageFactory() {
            @Override
            public Page create(Host host) {
                return new TerminalPage(host);
            }
        });
        setScreen(s);
        return s;
    }

    public static McScreen openHost(Screen parent) {
        McScreen s = new McScreen(parent, new McScreen.PageFactory() {
            @Override
            public Page create(Host host) {
                return new HostPage(host);
            }
        });
        setScreen(s);
        return s;
    }

    //#if MC >= 1.21.9
    private static KeyMapping.Category category;

    /** The key category. Fabric registers it here; NeoForge registers it through its event. */
    public static KeyMapping.Category category(boolean register) {
        if (category == null) {
            //#if MC >= 1.21.11
            Identifier id = Identifier.fromNamespaceAndPath(EdxTerminal.MOD_ID, "main");
            //#else
            ResourceLocation id = ResourceLocation.fromNamespaceAndPath(EdxTerminal.MOD_ID, "main");
            //#endif
            category = register ? KeyMapping.Category.register(id) : new KeyMapping.Category(id);
        }
        return category;
    }
    //#endif

    /** J opens the Server Terminal. */
    public static KeyMapping newKey(boolean registerCategory) {
        //#if MC >= 1.21.9
        return new KeyMapping(KEY_NAME, InputConstants.Type.KEYSYM, Keys.J, category(registerCategory));
        //#else
        return new KeyMapping(KEY_NAME, InputConstants.Type.KEYSYM, Keys.J, KEY_CATEGORY);
        //#endif
    }

    /** True if the key is in the game's controls list (it was registered). */
    public static boolean keyRegistered(KeyMapping key) {
        for (KeyMapping k : Minecraft.getInstance().options.keyMappings) if (k == key) return true;
        return false;
    }

    /** Called every client tick by the loader entry point. */
    public static void clientTick(KeyMapping key) {
        while (key != null && key.consumeClick()) {
            if (!(currentScreen() instanceof McScreen)) openTerminal();
        }
        EdxTerminal.worldTick(worldOpen());
        SelfTest.tick();
    }

    /** The "Host for friends" button for the pause menu of a singleplayer world, or null. */
    public static AbstractWidget hostButton(final Screen screen) {
        if (!(screen instanceof PauseScreen) || !worldOpen()) return null;
        //#if MC >= 1.19.3
        return Button.builder(translatable("edx_screen_terminal.host.button"), new Button.OnPress() {
            @Override
            public void onPress(Button b) {
                openHost(screen);
            }
        }).bounds(4, 4, 120, 20).build();
        //#elif MC >= 1.16
        return new Button(4, 4, 120, 20, translatable("edx_screen_terminal.host.button"), new Button.OnPress() {
            @Override
            public void onPress(Button b) {
                openHost(screen);
            }
        });
        //#else
        return new Button(4, 4, 120, 20, "Host for friends", new Button.OnPress() {
            @Override
            public void onPress(Button b) {
                openHost(screen);
            }
        });
        //#endif
    }
}
