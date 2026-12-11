package net.edx.screenterminal.ui;

/** The E_DX Rose colours (same as the panel's default theme and the EDX Live Weather apps), as ARGB. */
public final class Palette {
    private Palette() {
    }

    public static final int BG = 0xF0160C12;
    public static final int FRAME = 0xFF0F080C;
    public static final int PANEL = 0xFF24131B;
    public static final int PANEL2 = 0xFF331A26;
    public static final int BORDER = 0xFF4A2735;
    public static final int CONSOLE = 0xFF0B0609;
    public static final int ROSE = 0xFFE7A3AD;
    public static final int ROSE_DARK = 0xFFC46B78;
    public static final int INK = 0xFFF1DFE3;
    public static final int BRIGHT = 0xFFFFF4F6;
    public static final int DIM = 0xFFB9A0A7;
    public static final int OK = 0xFF8FD6A5;
    public static final int WARN = 0xFFF0A359;
    public static final int BAD = 0xFFEC7A98;
    public static final int FOG = 0xFF9E8C99;
    public static final int STORM = 0xFFC45478;
    public static final int LILAC = 0xFFB9A0F0;
    public static final int NIGHT = 0xFF160C12;

    /** The weather-board idea: the side stripe changes colour with the server's state. */
    public static int forState(String state) {
        if ("running".equals(state)) return ROSE;
        if ("starting".equals(state) || "stopping".equals(state)) return WARN;
        if ("crashed".equals(state)) return STORM;
        return FOG;
    }
}
