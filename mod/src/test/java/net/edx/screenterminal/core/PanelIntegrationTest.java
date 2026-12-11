package net.edx.screenterminal.core;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * Runs the mod's panel client against a real panel. CI starts one with
 * {@code node test/panel-for-mod.js} and sets EDX_PANEL_URL; without it this test is skipped.
 */
class PanelIntegrationTest {
    private static final String USER = "ModTester";
    private static final String PASS = "mod tester password 1";

    @Test
    void fullSession() throws Exception {
        String url = System.getenv("EDX_PANEL_URL");
        assumeTrue(url != null && !url.trim().isEmpty(), "EDX_PANEL_URL not set");

        // First contact: the certificate isn't trusted yet, nothing is sent
        PanelClient.UntrustedCertificateException first = assertThrows(PanelClient.UntrustedCertificateException.class,
            () -> new PanelClient(url, null, null).hello());
        assertFalse(first.changed);
        String fp = first.fingerprint;
        // A different pinned certificate is reported as changed
        assertTrue(assertThrows(PanelClient.UntrustedCertificateException.class, () -> new PanelClient(url, "AA:BB", null).hello()).changed);

        PanelClient c = new PanelClient(url, fp, null);
        assertEquals("Mod test", c.hello());
        assertThrows(PanelClient.PanelException.class, () -> c.login(USER, "wrong password here"));
        PanelClient.Me me = c.login(USER, PASS);
        assertEquals(USER, me.name());
        assertTrue(me.can("power"));
        String token = c.token();
        assertNotNull(token);

        // The saved token re-opens the session without the password
        PanelClient c2 = new PanelClient(url, fp, token);
        c2.hello();
        assertEquals(USER, c2.resume().name());

        // Reached by a name that isn't in the panel's certificate (like a public IP or a tunnel):
        // the pinned certificate is still accepted, and a wrong pin still isn't
        String alias = System.getenv("EDX_PANEL_ALIAS_URL");
        if (alias != null && !alias.trim().isEmpty()) {
            assertEquals("Mod test", new PanelClient(alias, fp, null).hello());
            assertThrows(IOException.class, () -> new PanelClient(alias, "AA:BB", null).hello());
        }

        c2.power("start");
        for (int i = 0; i < 60 && !"running".equals(c2.status().state); i++) Thread.sleep(250);
        assertEquals("running", c2.status().state);

        c2.send("join .Odd_Name");
        c2.send("/tps");
        Thread.sleep(800);
        List<PanelClient.Line> lines = c2.console(0);
        assertFalse(lines.isEmpty());
        long last = lines.get(lines.size() - 1).n();
        c2.send("list");
        Thread.sleep(600);
        List<PanelClient.Line> more = c2.console(last);
        assertFalse(more.isEmpty());
        assertTrue(more.get(0).n() > last);

        PanelClient.Status s = c2.status();
        assertTrue(s.players.contains(".Odd_Name"), s.players.toString());
        assertTrue(s.tps > 0);

        c2.power("stop");
        for (int i = 0; i < 60 && !"stopped".equals(c2.status().state); i++) Thread.sleep(250);
        assertEquals("stopped", c2.status().state);

        c2.logout();
        assertFalse(c2.loggedIn());
        PanelClient.PanelException gone = assertThrows(PanelClient.PanelException.class, () -> new PanelClient(url, fp, token).resume());
        assertTrue(gone.loggedOut());

        IOException closed = assertThrows(IOException.class, () -> new PanelClient("https://127.0.0.1:1", fp, null).hello());
        assertFalse(closed instanceof PanelClient.UntrustedCertificateException);
    }
}
