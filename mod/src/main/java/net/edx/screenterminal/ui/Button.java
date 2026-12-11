package net.edx.screenterminal.ui;

/** A flat E_DX button: dark rose fill, rose edge when hovered or focused, dimmed when off. */
public final class Button extends Widget {
    public String label;
    private final Runnable action;

    public Button(String label, int x, int y, int w, int h, Runnable action) {
        super(x, y, w, h);
        this.label = label;
        this.action = action;
    }

    @Override
    public void draw(Gfx g, int mx, int my, boolean focused, int tick) {
        boolean hot = active && (contains(mx, my) || focused);
        g.fill(x, y, x + w, y + h, !active ? Palette.PANEL : hot ? Palette.ROSE_DARK : Palette.PANEL2);
        int edge = !active ? Palette.PANEL2 : hot ? Palette.ROSE : Palette.BORDER;
        g.fill(x, y, x + w, y + 1, edge);
        g.fill(x, y + h - 1, x + w, y + h, edge);
        g.fill(x, y, x + 1, y + h, edge);
        g.fill(x + w - 1, y, x + w, y + h, edge);
        String t = g.trim(label, w - 6);
        g.text(t, x + (w - g.width(t)) / 2, y + (h - 8) / 2, !active ? Palette.FOG : hot ? Palette.BRIGHT : Palette.INK);
    }

    @Override
    public boolean click(double mx, double my) {
        if (!active) return false;
        press();
        return true;
    }

    @Override
    public boolean key(int key, int mods) {
        if (active && (Keys.enter(key) || key == 32)) {
            press();
            return true;
        }
        return false;
    }

    public void press() {
        if (active) action.run();
    }

    @Override
    public boolean focusable() {
        return active;
    }
}
