package net.edx.screenterminal.ui;

/**
 * A one-line text box. Handles typing, the cursor keys, Home/End, Backspace/Delete, select-all
 * and copy/cut/paste through the {@link Host}'s clipboard. Password boxes show dots.
 */
public final class TextField extends Widget {
    public interface Listener {
        void changed(String value);
    }

    private String value = "";
    private int cursor;
    private boolean selectAll;
    public int maxLength = 256;
    public String hint = "";
    public boolean password;
    public boolean editable = true;
    private Listener listener;
    private final Host host;

    public TextField(Host host, int x, int y, int w, int h) {
        super(x, y, w, h);
        this.host = host;
    }

    public String value() {
        return value;
    }

    public void setValue(String v) {
        value = v == null ? "" : v.length() > maxLength ? v.substring(0, maxLength) : v;
        cursor = value.length();
        selectAll = false;
        if (listener != null) listener.changed(value);
    }

    public void onChange(Listener l) {
        listener = l;
    }

    public int cursor() {
        return cursor;
    }

    private String shown(String s) {
        if (!password) return s;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) sb.append('•');
        return sb.toString();
    }

    @Override
    public void draw(Gfx g, int mx, int my, boolean focused, int tick) {
        g.fill(x, y, x + w, y + h, focused ? Palette.ROSE : Palette.BORDER);
        g.fill(x + 1, y + 1, x + w - 1, y + h - 1, Palette.CONSOLE);
        int tx = x + 4, ty = y + (h - 8) / 2, room = w - 8;
        if (value.isEmpty() && !focused) {
            g.text(g.trim(hint, room), tx, ty, Palette.FOG);
            return;
        }
        if (value.isEmpty() && !hint.isEmpty() && focused) g.text(g.trim(hint, room), tx, ty, 0xFF6E5A66);
        String before = g.tail(shown(value.substring(0, cursor)), room - 2);
        String after = g.trim(shown(value.substring(cursor)), room - 2 - g.width(before));
        int colour = editable ? Palette.INK : Palette.FOG;
        if (selectAll && !value.isEmpty()) g.fill(tx - 1, ty - 1, tx + g.width(before + after) + 1, ty + 9, Palette.ROSE_DARK);
        g.text(before + after, tx, ty, colour);
        if (focused && editable && (tick / 6) % 2 == 0) {
            int cx = tx + g.width(before);
            g.fill(cx, ty - 1, cx + 1, ty + 9, Palette.ROSE);
        }
    }

    @Override
    public boolean click(double mx, double my) {
        cursor = value.length();
        selectAll = false;
        return true;
    }

    @Override
    public boolean focusable() {
        return true;
    }

    private void replace(String text) {
        if (!editable) return;
        String v = selectAll ? "" : value;
        int at = selectAll ? 0 : cursor;
        StringBuilder sb = new StringBuilder();
        for (char c : text.toCharArray()) if (allowed(c)) sb.append(c);
        String add = sb.toString();
        if (v.length() + add.length() > maxLength) add = add.substring(0, Math.max(0, maxLength - v.length()));
        value = v.substring(0, at) + add + v.substring(at);
        cursor = at + add.length();
        selectAll = false;
        if (listener != null) listener.changed(value);
    }

    /** Printable characters only: no control codes or Minecraft colour codes. */
    public static boolean allowed(char c) {
        return c >= 32 && c != 127 && c != '§' && !(c >= 0x80 && c <= 0x9f);
    }

    @Override
    public boolean typed(char c) {
        if (!editable || !allowed(c)) return false;
        replace(String.valueOf(c));
        return true;
    }

    @Override
    public boolean key(int key, int mods) {
        if (Keys.shortcut(mods)) {
            if (key == Keys.A) {
                selectAll = true;
                cursor = value.length();
                return true;
            }
            if (key == Keys.C) {
                if (!password) host.copyToClipboard(value);
                return true;
            }
            if (key == Keys.X) {
                if (!password) host.copyToClipboard(value);
                if (editable) {
                    selectAll = true;
                    replace("");
                }
                return true;
            }
            if (key == Keys.V) {
                String clip = host.readClipboard();
                if (clip != null) replace(clip.replace("\r", "").replace('\n', ' '));
                return true;
            }
        }
        switch (key) {
            case Keys.BACKSPACE:
                if (!editable) return true;
                if (selectAll) replace("");
                else if (cursor > 0) {
                    value = value.substring(0, cursor - 1) + value.substring(cursor);
                    cursor--;
                    if (listener != null) listener.changed(value);
                }
                return true;
            case Keys.DELETE:
                if (!editable) return true;
                if (selectAll) replace("");
                else if (cursor < value.length()) {
                    value = value.substring(0, cursor) + value.substring(cursor + 1);
                    if (listener != null) listener.changed(value);
                }
                return true;
            case Keys.LEFT:
                selectAll = false;
                if (cursor > 0) cursor--;
                return true;
            case Keys.RIGHT:
                selectAll = false;
                if (cursor < value.length()) cursor++;
                return true;
            case Keys.HOME:
                selectAll = false;
                cursor = 0;
                return true;
            case Keys.END:
                selectAll = false;
                cursor = value.length();
                return true;
            default:
                return false;
        }
    }
}
