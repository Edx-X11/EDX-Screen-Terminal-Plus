package net.edx.screenterminal.client;

import net.edx.screenterminal.ui.Host;
import net.edx.screenterminal.ui.Page;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.server.IntegratedServer;
//#if MC >= 26.1
import net.minecraft.client.gui.GuiGraphicsExtractor;
//#elif MC >= 1.20
import net.minecraft.client.gui.GuiGraphics;
//#elif MC >= 1.16
import com.mojang.blaze3d.vertex.PoseStack;
//#endif
//#if MC >= 1.21.9
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
//#endif
//#if MC >= 26.2
import net.minecraft.server.MinecraftServer;
//#endif
//#if MC < 26.3
import net.minecraft.world.level.GameType;
//#endif

/**
 * The one Minecraft screen class the mod uses. It shows a {@link Page} and hands it the game's
 * input, so the pages themselves contain no Minecraft code. Also the {@link Host} the pages use.
 */
public final class McScreen extends Screen implements Host {
    public interface PageFactory {
        Page create(Host host);
    }

    private final Screen parent;
    private Page page;
    private int mouseX, mouseY;

    public McScreen(Screen parent, PageFactory factory) {
        super(Mc.literal("E_DX SCREEN TERMINAL+"));
        this.parent = parent;
        this.page = factory.create(this);
    }

    public Page page() {
        return page;
    }

    private Minecraft mc() {
        return Minecraft.getInstance();
    }

    // ------------------------------------------------------------------ Host

    @Override
    public void leave() {
        if (page != null) page.closed();
        Mc.setScreen(parent);
    }

    @Override
    public void showPage(Page next) {
        if (page != null) page.closed();
        page = next;
        page.resize(width, height);
    }

    @Override
    public void copyToClipboard(String text) {
        mc().keyboardHandler.setClipboard(text);
    }

    @Override
    public String readClipboard() {
        return mc().keyboardHandler.getClipboard();
    }

    @Override
    public void runOnMain(Runnable r) {
        mc().execute(r);
    }

    @Override
    public boolean worldOpen() {
        return mc().hasSingleplayerServer() && mc().getSingleplayerServer() != null;
    }

    @Override
    public boolean worldPublished() {
        IntegratedServer s = mc().getSingleplayerServer();
        return s != null && s.isPublished();
    }

    @Override
    public int worldPort() {
        IntegratedServer s = mc().getSingleplayerServer();
        return s != null && s.isPublished() ? s.getPort() : 0;
    }

    @Override
    public boolean publishWorld(boolean cheats, int port) {
        IntegratedServer s = mc().getSingleplayerServer();
        if (s == null) return false;
        //#if MC >= 26.3
        return s.publishServer(MinecraftServer.MultiplayerScope.LAN, cheats, port);
        //#elif MC >= 26.2
        return s.publishServer(MinecraftServer.MultiplayerScope.LAN, gameMode(), cheats, port);
        //#else
        return s.publishServer(gameMode(), cheats, port);
        //#endif
    }

    //#if MC < 26.3
    /** Friends join in the game mode the host is playing in. */
    private GameType gameMode() {
        return mc().gameMode != null ? mc().gameMode.getPlayerMode() : GameType.SURVIVAL;
    }
    //#endif

    // ------------------------------------------------------------------ Screen

    @Override
    protected void init() {
        page.resize(width, height);
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }

    @Override
    public void tick() {
        page.tick();
    }

    @Override
    public void removed() {
        page.closed();
        super.removed();
    }

    @Override
    public void onClose() {
        page.close();
    }

    @Override
    public void mouseMoved(double x, double y) {
        mouseX = (int) x;
        mouseY = (int) y;
    }

    //#if MC >= 26.4
    @Override
    public void extractRenderState(GuiGraphicsExtractor g) {
        page.draw(new McGfx(font, g), mouseX, mouseY);
    }
    //#elif MC >= 26.1
    @Override
    public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float partialTick) {
        mouseX = mx;
        mouseY = my;
        page.draw(new McGfx(font, g), mx, my);
    }
    //#elif MC >= 1.20
    @Override
    public void render(GuiGraphics g, int mx, int my, float partialTick) {
        mouseX = mx;
        mouseY = my;
        page.draw(new McGfx(font, g), mx, my);
    }
    //#elif MC >= 1.16
    @Override
    public void render(PoseStack pose, int mx, int my, float partialTick) {
        mouseX = mx;
        mouseY = my;
        page.draw(new McGfx(font, pose), mx, my);
    }
    //#else
    @Override
    public void render(int mx, int my, float partialTick) {
        mouseX = mx;
        mouseY = my;
        page.draw(new McGfx(font), mx, my);
    }
    //#endif

    //#if MC >= 1.21.9
    @Override
    public boolean keyPressed(KeyEvent e) {
        return page.key(e.key(), e.modifiers());
    }

    @Override
    public boolean charTyped(CharacterEvent e) {
        boolean used = false;
        for (char c : Character.toChars(e.codepoint())) used |= page.typed(c);
        return used;
    }

    @Override
    public boolean mouseClicked(MouseButtonEvent e, boolean doubleClick) {
        return page.mouseDown(e.x(), e.y(), e.button());
    }
    //#else
    @Override
    public boolean keyPressed(int key, int scancode, int mods) {
        return page.key(key, mods);
    }

    @Override
    public boolean charTyped(char c, int mods) {
        return page.typed(c);
    }

    @Override
    public boolean mouseClicked(double x, double y, int button) {
        return page.mouseDown(x, y, button);
    }
    //#endif

    //#if MC >= 1.20.2
    @Override
    public boolean mouseScrolled(double x, double y, double h, double v) {
        return page.scroll(x, y, v);
    }
    //#else
    @Override
    public boolean mouseScrolled(double x, double y, double amount) {
        return page.scroll(x, y, amount);
    }
    //#endif
}
