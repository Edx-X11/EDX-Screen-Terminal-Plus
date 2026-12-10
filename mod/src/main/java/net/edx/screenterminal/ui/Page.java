package net.edx.screenterminal.ui;

import java.util.ArrayList;
import java.util.List;

/**
 * A screen's contents, without any Minecraft code: the version bridge forwards size changes,
 * drawing, mouse, keys and ticks here. Tab moves between controls, Escape closes.
 */
public abstract class Page {
    protected final Host host;
    protected int width, height;
    protected final List<Widget> widgets = new ArrayList<Widget>();
    protected Widget focus;
    protected int tick;

    protected Page(Host host) {
        this.host = host;
    }

    /** Called when the page opens and whenever the window is resized. */
    public final void resize(int w, int h) {
        width = w;
        height = h;
        rebuild();
    }

    /** Lays the controls out again (after a size or mode change). */
    public final void rebuild() {
        Widget old = focus;
        widgets.clear();
        focus = null;
        build();
        if (focus == null && old != null) {
            for (Widget wd : widgets) if (wd.getClass() == old.getClass() && wd.x == old.x && wd.y == old.y) focus = wd;
        }
    }

    protected abstract void build();

    protected <T extends Widget> T add(T w) {
        widgets.add(w);
        return w;
    }

    protected void focus(Widget w) {
        focus = w;
    }

    public Widget focused() {
        return focus;
    }

    public List<Widget> widgets() {
        return widgets;
    }

    public void draw(Gfx g, int mx, int my) {
        drawBackground(g, mx, my);
        for (Widget w : widgets) w.draw(g, mx, my, w == focus, tick);
        drawForeground(g, mx, my);
    }

    protected abstract void drawBackground(Gfx g, int mx, int my);

    protected void drawForeground(Gfx g, int mx, int my) {
    }

    public boolean mouseDown(double mx, double my, int button) {
        if (button != 0) return false;
        for (int i = widgets.size() - 1; i >= 0; i--) {
            Widget w = widgets.get(i);
            if (w.contains(mx, my)) {
                if (w.focusable()) focus = w;
                return w.click(mx, my);
            }
        }
        focus = null;
        return false;
    }

    public boolean scroll(double mx, double my, double amount) {
        return false;
    }

    public boolean key(int key, int mods) {
        if (key == Keys.ESCAPE) {
            close();
            return true;
        }
        if (key == Keys.TAB) {
            cycleFocus((mods & Keys.MOD_SHIFT) != 0 ? -1 : 1);
            return true;
        }
        return focus != null && focus.key(key, mods);
    }

    public boolean typed(char c) {
        return focus != null && focus.typed(c);
    }

    public void tick() {
        tick++;
    }

    protected void cycleFocus(int dir) {
        List<Widget> f = new ArrayList<Widget>();
        for (Widget w : widgets) if (w.focusable()) f.add(w);
        if (f.isEmpty()) return;
        int i = f.indexOf(focus);
        i = i < 0 ? (dir > 0 ? 0 : f.size() - 1) : (i + dir + f.size()) % f.size();
        focus = f.get(i);
    }

    /** Called when the player leaves (Escape or a Back/Close button). */
    public void close() {
        closed();
        host.leave();
    }

    /** The page is going away (closed, or the game switched to another screen). */
    public void closed() {
    }
}
