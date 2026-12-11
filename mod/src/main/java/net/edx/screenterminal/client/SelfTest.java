package net.edx.screenterminal.client;

import net.edx.screenterminal.core.EdxTerminal;
import net.edx.screenterminal.ui.HostPage;
import net.edx.screenterminal.ui.Page;
import net.edx.screenterminal.ui.TerminalPage;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * An end-to-end check that runs inside a real Minecraft client of every supported version, when
 * the game is started with {@code -Dedx.selftest=<result file>} (CI does this on a virtual
 * screen). It opens the mod's screens, logs in to a test panel ({@code EDX_PANEL_URL}), starts
 * the test server, sends a command and reads the reply, then writes PASS or FAIL and quits.
 * "EDX-SELFTEST SHOT name" lines tell CI when to take a screenshot. Does nothing otherwise.
 */
public final class SelfTest {
    private SelfTest() {
    }

    private static final String OUT = System.getProperty("edx.selftest", System.getenv("EDX_SELFTEST") == null ? "" : System.getenv("EDX_SELFTEST"));
    private static KeyMapping key;
    private static int ticks, step, wait, stepTicks;
    private static McScreen screen;
    private static boolean done;
    private static final StringBuilder report = new StringBuilder();

    public static void setKey(KeyMapping k) {
        key = k;
    }

    public static boolean enabled() {
        return !OUT.isEmpty();
    }

    private static void log(String s) {
        EdxTerminal.log("EDX-SELFTEST " + s);
        report.append(s).append('\n');
    }

    private static void shot(String name) {
        log("SHOT " + name);
        wait = 50; // hold the screen still for the screenshot (2.5 s)
    }

    private static void finish(boolean pass, String why) {
        if (done) return;
        done = true;
        log(pass ? "PASS" : "FAIL " + why);
        try (FileOutputStream out = new FileOutputStream(new File(OUT))) {
            out.write(report.toString().getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            EdxTerminal.log("Can't write the self-test result: " + e);
        }
        Minecraft.getInstance().stop();
    }

    /** True while the Mojang loading screen is up. Dev runs use Mojang's names, so a lookup works on every version. */
    private static boolean loading() {
        try {
            Object mc = Minecraft.getInstance();
            for (String holder : new String[] { "", "gui" }) {
                Object o = mc;
                if (!holder.isEmpty()) o = mc.getClass().getField(holder).get(mc);
                try {
                    return o.getClass().getMethod("getOverlay").invoke(o) != null;
                } catch (NoSuchMethodException e) {
                    // try the next place
                }
            }
        } catch (Exception e) {
            // can't tell: rely on the wait
        }
        return false;
    }

    private static Page page() {
        return screen == null ? null : screen.page();
    }

    private static void next() {
        step++;
        stepTicks = 0;
    }

    /** Waits for {@code cond}; fails the test after {@code limit} ticks. */
    private static boolean waitFor(boolean cond, int limit, String what) {
        if (cond) return true;
        if (stepTicks > limit) finish(false, "timed out waiting for " + what + (page() instanceof TerminalPage ? " (page says: " + ((TerminalPage) page()).message() + ")" : ""));
        return false;
    }

    static void tick() {
        if (!enabled() || done) return;
        ticks++;
        stepTicks++;
        if (ticks > 20 * 240) {
            finish(false, "the self-test took over 4 minutes (stuck at step " + step + ")");
            return;
        }
        if (wait > 0) {
            wait--;
            return;
        }
        String panel = System.getenv("EDX_PANEL_URL");
        switch (step) {
            case 0: // let the game finish loading (the Mojang screen) and settle
                if (stepTicks < 100 || (loading() && stepTicks < 2400)) return;
                log("Minecraft is running; current screen " + (Mc.currentScreen() == null ? "none" : Mc.currentScreen().getClass().getName()));
                if (key == null || !Mc.keyRegistered(key)) {
                    finish(false, "the J key was not registered in the controls list");
                    return;
                }
                log("OK the J key is registered");
                EdxTerminal.config().panelAddress = "";
                EdxTerminal.config().sessionToken = "";
                EdxTerminal.config().trustedFingerprint = "";
                screen = Mc.openTerminal();
                next();
                return;
            case 1:
                if (!waitFor(Mc.currentScreen() == screen && page() instanceof TerminalPage, 100, "the Server Terminal to open")) return;
                if (((TerminalPage) page()).mode() != TerminalPage.Mode.FORM) {
                    finish(false, "expected the log-in form, got " + ((TerminalPage) page()).mode());
                    return;
                }
                log("OK the Server Terminal opened on the log-in form");
                shot("terminal-login");
                next();
                return;
            case 2:
                if (panel == null || panel.isEmpty()) {
                    log("SKIP no EDX_PANEL_URL: not testing a real panel");
                    step = 20;
                    return;
                }
                ((TerminalPage) page()).fill(panel, "ModTester", "mod tester password 1");
                ((TerminalPage) page()).login();
                next();
                return;
            case 3:
                if (!waitFor(((TerminalPage) page()).mode() == TerminalPage.Mode.TRUST, 400, "the certificate question")) return;
                log("OK the panel's new certificate was shown for checking");
                shot("terminal-trust");
                next();
                return;
            case 4:
                ((TerminalPage) page()).trust();
                next();
                return;
            case 5:
                if (!waitFor(((TerminalPage) page()).mode() == TerminalPage.Mode.MAIN, 400, "logging in")) return;
                log("OK logged in to the panel");
                next();
                return;
            case 6:
                if (!waitFor(((TerminalPage) page()).powerActive("start"), 200, "the Start button")) return;
                // press Start like a player would
                for (net.edx.screenterminal.ui.Widget w : page().widgets()) {
                    if (w instanceof net.edx.screenterminal.ui.Button && "Start".equals(((net.edx.screenterminal.ui.Button) w).label)) ((net.edx.screenterminal.ui.Button) w).press();
                }
                next();
                return;
            case 7:
                if (!waitFor("running".equals(((TerminalPage) page()).status().state), 600, "the test server to start")) return;
                log("OK the test server is running");
                ((TerminalPage) page()).send("list");
                next();
                return;
            case 8:
                if (!waitFor(((TerminalPage) page()).hasLine("max of 20 players"), 400, "the reply to 'list'")) return;
                log("OK a command was sent and its reply arrived (" + ((TerminalPage) page()).consoleLines() + " console lines)");
                shot("terminal-console");
                next();
                return;
            case 9:
                for (net.edx.screenterminal.ui.Widget w : page().widgets()) {
                    if (w instanceof net.edx.screenterminal.ui.Button && "Stop".equals(((net.edx.screenterminal.ui.Button) w).label)) ((net.edx.screenterminal.ui.Button) w).press();
                }
                next();
                return;
            case 10:
                if (!waitFor("stopped".equals(((TerminalPage) page()).status().state), 600, "the test server to stop")) return;
                log("OK the test server stopped");
                step = 20;
                return;
            case 20: // Host for friends without a world: must explain, not crash
                screen = Mc.openHost(null);
                next();
                return;
            case 21:
                if (!waitFor(Mc.currentScreen() == screen && page() instanceof HostPage, 100, "Host for friends to open")) return;
                ((HostPage) page()).setUseUpnp(false);
                ((HostPage) page()).openToFriends();
                if (!((HostPage) page()).message().contains("singleplayer world")) {
                    finish(false, "Host for friends should ask for a world first, said: " + ((HostPage) page()).message());
                    return;
                }
                log("OK Host for friends asks for a singleplayer world first");
                shot("host-no-world");
                next();
                return;
            case 22:
                page().close();
                next();
                return;
            case 23:
                if (!waitFor(!(Mc.currentScreen() instanceof McScreen), 60, "the screen to close")) return;
                log("OK closing went back to the previous screen");
                finish(true, "");
                return;
            default:
        }
    }
}
