//#if NEOFORGE
package net.edx.screenterminal.neoforge;

import net.edx.screenterminal.client.Mc;
import net.edx.screenterminal.client.SelfTest;
import net.edx.screenterminal.core.EdxTerminal;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.gui.components.AbstractWidget;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLPaths;
import net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent;
import net.neoforged.neoforge.client.event.ScreenEvent;
import net.neoforged.neoforge.common.NeoForge;
//#if MC >= 1.20.5
import net.neoforged.api.distmarker.Dist;
import net.neoforged.neoforge.client.event.ClientTickEvent;
//#else
import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.loading.FMLEnvironment;
import net.neoforged.neoforge.event.TickEvent;
//#endif

import java.util.function.Consumer;

/**
 * E_DX SCREEN TERMINAL PLUS for NeoForge: J opens the Server Terminal, and "Host for friends"
 * on the singleplayer pause menu shares the world. Client only.
 */
//#if MC >= 1.20.5
@Mod(value = EdxTerminal.MOD_ID, dist = Dist.CLIENT)
//#else
@Mod(EdxTerminal.MOD_ID)
//#endif
public final class EdxTerminalNeoForge {
    private static KeyMapping openKey;

    public EdxTerminalNeoForge(IEventBus modBus) {
        //#if MC < 1.20.5
        if (FMLEnvironment.dist != Dist.CLIENT) return; // nothing to do on a dedicated server
        //#endif
        EdxTerminal.init(FMLPaths.CONFIGDIR.get());
        openKey = Mc.newKey(false);
        SelfTest.setKey(openKey);
        modBus.addListener(RegisterKeyMappingsEvent.class, new Consumer<RegisterKeyMappingsEvent>() {
            @Override
            public void accept(RegisterKeyMappingsEvent e) {
                //#if MC >= 1.21.9
                e.registerCategory(Mc.category(false));
                //#endif
                e.register(openKey);
            }
        });
        //#if MC >= 1.20.5
        NeoForge.EVENT_BUS.addListener(ClientTickEvent.Post.class, new Consumer<ClientTickEvent.Post>() {
            @Override
            public void accept(ClientTickEvent.Post e) {
                Mc.clientTick(openKey);
            }
        });
        //#else
        NeoForge.EVENT_BUS.addListener(TickEvent.ClientTickEvent.class, new Consumer<TickEvent.ClientTickEvent>() {
            @Override
            public void accept(TickEvent.ClientTickEvent e) {
                if (e.phase == TickEvent.Phase.END) Mc.clientTick(openKey);
            }
        });
        //#endif
        // "Host for friends" on the pause menu of a singleplayer world
        NeoForge.EVENT_BUS.addListener(ScreenEvent.Init.Post.class, new Consumer<ScreenEvent.Init.Post>() {
            @Override
            public void accept(ScreenEvent.Init.Post e) {
                AbstractWidget b = Mc.hostButton(e.getScreen());
                if (b != null) e.addListener(b);
            }
        });
    }
}
//#endif
