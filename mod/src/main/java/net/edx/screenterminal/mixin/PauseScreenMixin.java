//#if FABRIC && MC < 1.16
package net.edx.screenterminal.mixin;

import net.edx.screenterminal.client.Mc;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Minecraft 1.14 and 1.15 only: adds "Host for friends" to the pause menu (no Fabric screen API yet). */
@Mixin(PauseScreen.class)
public abstract class PauseScreenMixin extends Screen {
    protected PauseScreenMixin(Component title) {
        super(title);
    }

    @Inject(method = "init", at = @At("TAIL"))
    private void edx$addHostButton(CallbackInfo ci) {
        AbstractWidget b = Mc.hostButton((Screen) (Object) this);
        if (b != null) addButton(b);
    }
}
//#endif
