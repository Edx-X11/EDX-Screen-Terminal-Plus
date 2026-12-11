package net.edx.screenterminal.ui;

import net.edx.screenterminal.core.EdxTerminal;
import net.edx.screenterminal.core.PanelClient;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * The screens without Minecraft: these run on the same Java as each Minecraft version (8 to 25),
 * so the pages behave the same everywhere. A fake drawing surface records what was drawn.
 */
class UiTest {
    /** 6 pixels per character, like Minecraft's font roughly; records every text drawn. */
    static final class FakeGfx extends Gfx {
        final List<String> texts = new ArrayList<String>();
        int fills;
        boolean outside;
        final int w, h;

        FakeGfx(int w, int h) {
            this.w = w;
            this.h = h;
        }

        @Override
        public void fill(int x1, int y1, int x2, int y2, int argb) {
            fills++;
            if (x1 < 0 || y1 < 0 || x2 > w || y2 > h) outside = true;
            assertTrue((argb >>> 24) != 0, "every colour must have alpha, or old versions draw nothing");
        }

        @Override
        public void text(String s, int x, int y, int argb) {
            texts.add(s);
            if (x < 0 || y < 0 || x + width(s) > w + 1 || y + 8 > h) outside = true;
            assertTrue((argb >>> 24) != 0, "text colour needs alpha");
            for (char c : s.toCharArray()) assertTrue(c >= 32, "no control characters on screen");
        }

        @Override
        public int width(String s) {
            return s.length() * 6;
        }

        boolean shows(String part) {
            for (String t : texts) if (t.contains(part)) return true;
            return false;
        }
    }

    static final class FakeHost implements Host {
        String clipboard = "";
        boolean left, world, published;
        int port;
        final List<Runnable> queue = Collections.synchronizedList(new ArrayList<Runnable>());

        @Override public void leave() { left = true; }
        @Override public void showPage(Page page) { }
        @Override public void copyToClipboard(String text) { clipboard = text; }
        @Override public String readClipboard() { return clipboard; }
        @Override public void runOnMain(Runnable r) { queue.add(r); }
        @Override public boolean worldOpen() { return world; }
        @Override public boolean worldPublished() { return published; }
        @Override public int worldPort() { return port; }
        @Override public boolean publishWorld(boolean cheats, int p) {
            if (p == 1234) return false;
            published = true;
            port = p;
            return true;
        }

        void runQueued() {
            List<Runnable> copy;
            synchronized (queue) {
                copy = new ArrayList<Runnable>(queue);
                queue.clear();
            }
            for (Runnable r : copy) r.run();
        }
    }

    private static void type(Page p, String s) {
        for (char c : s.toCharArray()) p.typed(c);
    }

    @Test
    void textFieldEditing() {
        FakeHost host = new FakeHost();
        TextField f = new TextField(host, 0, 0, 100, 20);
        f.maxLength = 10;
        for (char c : "hello§c\u0007 world!".toCharArray()) f.typed(c);
        assertEquals("helloc wor", f.value(), "colour codes and control characters are dropped, length is capped");
        f.key(Keys.HOME, 0);
        f.key(Keys.DELETE, 0);
        assertEquals("elloc wor", f.value());
        f.key(Keys.END, 0);
        f.key(Keys.BACKSPACE, 0);
        f.key(Keys.LEFT, 0);
        f.typed('X');
        assertEquals("elloc wXo", f.value());
        f.key(Keys.A, Keys.MOD_CONTROL);
        f.key(Keys.C, Keys.MOD_CONTROL);
        assertEquals("elloc wXo", host.clipboard);
        f.typed('Z');
        assertEquals("Z", f.value(), "typing replaces a select-all");
        host.clipboard = "a\r\nb";
        f.key(Keys.V, Keys.MOD_SUPER);
        assertEquals("Za b", f.value(), "pasted line breaks become spaces");
        f.editable = false;
        f.typed('q');
        f.key(Keys.BACKSPACE, 0);
        assertEquals("Za b", f.value(), "read-only boxes can't be changed");
    }

    @Test
    void passwordsAreNeverShownOrCopied() {
        FakeHost host = new FakeHost();
        TextField f = new TextField(host, 0, 0, 200, 20);
        f.password = true;
        f.setValue("secret pass");
        f.key(Keys.A, Keys.MOD_CONTROL);
        f.key(Keys.C, Keys.MOD_CONTROL);
        assertEquals("", host.clipboard);
        FakeGfx g = new FakeGfx(400, 300);
        f.draw(g, 0, 0, true, 0);
        assertFalse(g.shows("secret"));
        assertTrue(g.shows("•••"));
    }

    @Test
    void wrappingAndTrimming() {
        FakeGfx g = new FakeGfx(100, 100);
        assertEquals(Arrays.asList("one two", "three", "four"), g.wrap("one two three four", 7 * 6));
        assertEquals("abc", g.trim("abcdef", 18));
        assertEquals("def", g.tail("abcdef", 18));
        assertEquals("", g.trim("abc", 0));
        for (String line : g.wrap("averyveryverylongwordwithnospaces and more", 30)) assertTrue(g.width(line) <= 30);
    }

    @Test
    void terminalFormDrawsAtEverySizeWithoutSpillingOver() {
        for (int[] size : new int[][] { { 320, 240 }, { 427, 240 }, { 640, 360 }, { 960, 540 }, { 1920, 1080 } }) {
            FakeHost host = new FakeHost();
            TerminalPage p = new TerminalPage(host);
            p.resize(size[0], size[1]);
            FakeGfx g = new FakeGfx(size[0], size[1]);
            p.draw(g, 0, 0);
            assertTrue(g.shows("LOG IN"), "form at " + size[0] + "x" + size[1]);
            assertFalse(g.outside, "something drawn outside the window at " + size[0] + "x" + size[1]);
            for (Widget w : p.widgets()) assertTrue(w.x >= 0 && w.y >= 0 && w.x + w.w <= size[0] && w.y + w.h <= size[1], "control off screen at " + size[0] + "x" + size[1]);
        }
    }

    @Test
    void terminalFormAsksForDetailsAndTabsBetweenBoxes() {
        FakeHost host = new FakeHost();
        EdxTerminal.config().panelAddress = "";
        EdxTerminal.config().username = "";
        TerminalPage p = new TerminalPage(host);
        p.resize(640, 360);
        assertEquals(TerminalPage.Mode.FORM, p.mode());
        Widget first = p.focused();
        assertTrue(first instanceof TextField);
        type(p, "127.0.0.1:1");
        p.key(Keys.TAB, 0);
        type(p, "me");
        p.key(Keys.TAB, 0);
        assertNotSame(first, p.focused());
        p.key(Keys.ENTER, 0);
        assertTrue(p.message().contains("username and password"), p.message());
        p.key(Keys.ESCAPE, 0);
        assertTrue(host.left, "Escape leaves");
    }

    @Test
    void consoleLinesAreColouredAndKept() {
        assertEquals(Palette.LILAC, TerminalPage.colourFor(new PanelClient.Line(1, "panel", "x")));
        assertEquals(Palette.ROSE, TerminalPage.colourFor(new PanelClient.Line(1, "out", "> say hi")));
        assertEquals(Palette.BAD, TerminalPage.colourFor(new PanelClient.Line(1, "out", "[ERROR] boom")));
        assertEquals(Palette.WARN, TerminalPage.colourFor(new PanelClient.Line(1, "out", "[WARN] hmm")));
        assertEquals(Palette.INK, TerminalPage.colourFor(new PanelClient.Line(1, "out", "Done (3s)!")));
        assertEquals("-", TerminalPage.uptime(0));
        assertEquals("5m", TerminalPage.uptime(300));
        assertEquals("2h 1m", TerminalPage.uptime(7260));
    }

    @Test
    void hostForFriendsChecksThePortAndTheWorld() {
        FakeHost host = new FakeHost();
        HostPage p = new HostPage(host);
        p.resize(427, 240);
        p.setUseUpnp(false);
        p.setPortText("80");
        p.openToFriends();
        assertTrue(p.messageBad() && p.message().contains("1024"), p.message());
        p.setPortText("25570");
        p.openToFriends();
        assertTrue(p.message().contains("singleplayer world"), p.message());
        host.world = true;
        p.setPortText("1234");
        p.openToFriends();
        assertTrue(p.message().contains("Couldn't open"), p.message());
        p.setPortText("25570");
        p.openToFriends();
        assertFalse(p.messageBad(), p.message());
        assertTrue(host.published);
        assertEquals(25570, EdxTerminal.sharedPort);
        FakeGfx g = new FakeGfx(427, 240);
        p.draw(g, 0, 0);
        assertTrue(g.shows("open on port 25570"));
        assertFalse(g.outside);
        // closing the world forgets what was shared
        EdxTerminal.worldTick(false);
        assertEquals(0, EdxTerminal.sharedPort);
        assertTrue(HostPage.isCgnat("100.64.1.2") && HostPage.isCgnat("100.127.0.1"));
        assertFalse(HostPage.isCgnat("100.128.0.1") || HostPage.isCgnat("81.2.3.4") || HostPage.isCgnat("nonsense"));
    }

    @Test
    void buttonsOnlyWorkWhenActive() {
        final int[] presses = { 0 };
        Button b = new Button("Go", 0, 0, 50, 20, new Runnable() {
            @Override
            public void run() {
                presses[0]++;
            }
        });
        assertTrue(b.click(5, 5));
        b.key(Keys.ENTER, 0);
        b.active = false;
        assertFalse(b.click(5, 5));
        b.press();
        assertEquals(2, presses[0]);
    }

    @Test
    void wholeSessionAgainstARealPanel() throws Exception {
        String url = System.getenv("EDX_PANEL_URL");
        org.junit.jupiter.api.Assumptions.assumeTrue(url != null && !url.trim().isEmpty(), "EDX_PANEL_URL not set");
        EdxTerminal.config().panelAddress = "";
        EdxTerminal.config().sessionToken = "";
        EdxTerminal.config().trustedFingerprint = "";
        FakeHost host = new FakeHost();
        TerminalPage p = new TerminalPage(host);
        p.resize(854, 480);
        p.fill(url, "ModTester", "mod tester password 1");
        p.login();
        waitFor(host, p, TerminalPage.Mode.TRUST);
        p.trust();
        waitFor(host, p, TerminalPage.Mode.MAIN);
        FakeGfx g = new FakeGfx(854, 480);
        p.draw(g, 0, 0);
        assertTrue(g.shows("PLAYERS"));
        assertFalse(g.outside);
        p.key(Keys.ESCAPE, 0);
        assertTrue(host.left);
    }

    private static void waitFor(FakeHost host, TerminalPage p, TerminalPage.Mode mode) throws InterruptedException {
        for (int i = 0; i < 100 && p.mode() != mode; i++) {
            Thread.sleep(100);
            host.runQueued();
        }
        assertEquals(mode, p.mode(), p.message());
    }
}
