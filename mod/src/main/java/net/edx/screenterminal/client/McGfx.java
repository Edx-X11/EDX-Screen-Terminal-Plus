package net.edx.screenterminal.client;

import net.edx.screenterminal.ui.Gfx;
import net.minecraft.client.gui.Font;
//#if MC >= 26.1
import net.minecraft.client.gui.GuiGraphicsExtractor;
//#elif MC >= 1.20
import net.minecraft.client.gui.GuiGraphics;
//#elif MC >= 1.16
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.gui.GuiComponent;
//#else
import net.minecraft.client.gui.GuiComponent;
//#endif

/** Draws the mod's pages with this Minecraft version's drawing API. */
final class McGfx extends Gfx {
    private final Font font;
    //#if MC >= 26.1
    private final GuiGraphicsExtractor g;

    McGfx(Font font, GuiGraphicsExtractor g) {
        this.font = font;
        this.g = g;
    }
    //#elif MC >= 1.20
    private final GuiGraphics g;

    McGfx(Font font, GuiGraphics g) {
        this.font = font;
        this.g = g;
    }
    //#elif MC >= 1.16
    private final PoseStack pose;

    McGfx(Font font, PoseStack pose) {
        this.font = font;
        this.pose = pose;
    }
    //#else
    McGfx(Font font) {
        this.font = font;
    }
    //#endif

    @Override
    public void fill(int x1, int y1, int x2, int y2, int argb) {
        if (x2 <= x1 || y2 <= y1) return;
        //#if MC >= 1.20
        g.fill(x1, y1, x2, y2, argb);
        //#elif MC >= 1.16
        GuiComponent.fill(pose, x1, y1, x2, y2, argb);
        //#else
        GuiComponent.fill(x1, y1, x2, y2, argb);
        //#endif
    }

    @Override
    public void text(String s, int x, int y, int argb) {
        if (s == null || s.isEmpty()) return;
        //#if MC >= 26.1
        g.text(font, s, x, y, argb, false);
        //#elif MC >= 1.20
        g.drawString(font, s, x, y, argb, false);
        //#elif MC >= 1.16
        font.draw(pose, s, x, y, argb);
        //#else
        font.draw(s, x, y, argb);
        //#endif
    }

    @Override
    public int width(String s) {
        return s == null ? 0 : font.width(s);
    }
}
