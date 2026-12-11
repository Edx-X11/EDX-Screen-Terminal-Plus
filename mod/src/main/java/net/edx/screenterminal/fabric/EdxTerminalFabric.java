//#if FABRIC
package net.edx.screenterminal.fabric;

import net.edx.screenterminal.client.Mc;
import net.edx.screenterminal.client.SelfTest;
import net.edx.screenterminal.core.EdxTerminal;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
//#if MC >= 26.1
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
//#else
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
//#endif
//#if MC >= 1.16
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.Screen;
//#endif

/**
 * E_DX SCREEN TERMINAL PLUS for Fabric and Quilt.
 * <ul>
 *   <li>J opens the Server Terminal: log in to your panel and run the server from in-game.</li>
 *   <li>"Host for friends" on the singleplayer pause menu opens the world and asks the router to
 *       forward the port, then shows the address to give your friends.</li>
 * </ul>
 */
public final class EdxTerminalFabric implements ClientModInitializer {
    private static KeyMapping openKey;

    @Override
    public void onInitializeClient() {
        EdxTerminal.init(FabricLoader.getInstance().getConfigDir());
        //#if MC >= 26.1
        openKey = KeyMappingHelper.registerKeyMapping(Mc.newKey(true));
        //#else
        openKey = KeyBindingHelper.registerKeyBinding(Mc.newKey(true));
        //#endif
        SelfTest.setKey(openKey);

        ClientTickEvents.END_CLIENT_TICK.register(new ClientTickEvents.EndTick() {
            @Override
            public void onEndTick(Minecraft client) {
                Mc.clientTick(openKey);
            }
        });

        //#if MC >= 1.16
        // "Host for friends" on the pause menu of a singleplayer world
        ScreenEvents.AFTER_INIT.register(new ScreenEvents.AfterInit() {
            @Override
            public void afterInit(Minecraft client, Screen screen, int width, int height) {
                AbstractWidget b = Mc.hostButton(screen);
                //#if MC >= 26.1
                if (b != null) Screens.getWidgets(screen).add(b);
                //#else
                if (b != null) Screens.getButtons(screen).add(b);
                //#endif
            }
        });
        //#endif
        // (1.14 and 1.15 have no Fabric screen API: PauseScreenMixin adds the button there.)
    }
}
//#endif
