package net.edx.screenterminal.core;

/** Makes text from the panel or a router safe to draw: no control, bidi or formatting codes. */
public final class TextSafety {
    private TextSafety() {
    }

    public static String clean(String s, int max) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(Math.min(s.length(), max));
        for (int i = 0; i < s.length() && sb.length() < max; i++) {
            char c = s.charAt(i);
            if (c == '§') { i++; continue; }               // Minecraft colour code and its letter
            if (c == '\t') { sb.append("  "); continue; }
            if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) continue;  // control characters
            if ((c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069) || c == 0xfeff) continue; // zero-width and direction marks
            sb.append(c);
        }
        return sb.toString();
    }
}
