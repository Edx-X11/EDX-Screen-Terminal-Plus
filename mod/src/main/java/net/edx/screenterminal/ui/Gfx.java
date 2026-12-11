package net.edx.screenterminal.ui;

import java.util.ArrayList;
import java.util.List;

/**
 * The only drawing the mod's screens need: rectangles and one line of text. Each Minecraft
 * version supplies its own (the drawing API changed many times between 1.14 and 26.x); tests
 * supply a fake one.
 */
public abstract class Gfx {
    public static final int LINE = 10;

    public abstract void fill(int x1, int y1, int x2, int y2, int argb);

    public abstract void text(String s, int x, int y, int argb);

    public abstract int width(String s);

    /** Cuts {@code s} so it fits in {@code max} pixels. */
    public String trim(String s, int max) {
        if (max <= 0) return "";
        if (width(s) <= max) return s;
        int lo = 0, hi = s.length();
        while (lo < hi) {
            int mid = (lo + hi + 1) / 2;
            if (width(s.substring(0, mid)) <= max) lo = mid;
            else hi = mid - 1;
        }
        return s.substring(0, lo);
    }

    /** The end of {@code s} that fits in {@code max} pixels (for text boxes scrolled to the cursor). */
    public String tail(String s, int max) {
        if (width(s) <= max) return s;
        int lo = 0, hi = s.length();
        while (lo < hi) {
            int mid = (lo + hi) / 2;
            if (width(s.substring(mid)) <= max) hi = mid;
            else lo = mid + 1;
        }
        return s.substring(lo);
    }

    /** Breaks {@code s} into lines no wider than {@code max}, at spaces where it can. */
    public List<String> wrap(String s, int max) {
        List<String> out = new ArrayList<String>();
        if (s == null || s.isEmpty()) return out;
        String rest = s;
        while (!rest.isEmpty()) {
            if (width(rest) <= max) {
                out.add(rest);
                break;
            }
            String part = trim(rest, max);
            if (part.isEmpty()) part = rest.substring(0, 1);
            int space = part.lastIndexOf(' ');
            if (space > 0 && part.length() < rest.length() && rest.charAt(part.length()) != ' ') part = part.substring(0, space);
            out.add(part);
            rest = rest.substring(part.length());
            while (rest.startsWith(" ")) rest = rest.substring(1);
        }
        return out;
    }

    public void centred(String s, int cx, int y, int argb) {
        text(s, cx - width(s) / 2, y, argb);
    }
}
