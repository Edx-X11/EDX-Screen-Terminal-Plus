package net.edx.screenterminal.ui;

/** A control on a page. Pages draw them and send them mouse and keyboard input. */
public abstract class Widget {
    public int x, y, w, h;
    public boolean active = true;

    protected Widget(int x, int y, int w, int h) {
        this.x = x;
        this.y = y;
        this.w = w;
        this.h = h;
    }

    public boolean contains(double mx, double my) {
        return mx >= x && mx < x + w && my >= y && my < y + h;
    }

    public abstract void draw(Gfx g, int mouseX, int mouseY, boolean focused, int tick);

    /** True if it took the click (and should get keyboard focus). */
    public boolean click(double mx, double my) {
        return false;
    }

    public boolean key(int key, int mods) {
        return false;
    }

    public boolean typed(char c) {
        return false;
    }

    public boolean focusable() {
        return false;
    }
}
