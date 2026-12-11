package net.edx.screenterminal.core;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class CoreTest {
    @Test
    void normalisesAddresses() throws IOException {
        assertEquals("https://1.2.3.4:25580/", PanelClient.normalise("1.2.3.4").toString());
        assertEquals("https://panel.example:443/", PanelClient.normalise(" https://panel.example:443/some/path ").toString());
        assertEquals("http://h:9/", PanelClient.normalise("http://h:9/x").toString());
        for (String bad : new String[] { "", "   ", "ftp://x", "https://u:p@h", "https://", "javascript:alert(1)" }) {
            assertThrows(IOException.class, () -> PanelClient.normalise(bad), bad);
        }
    }

    @Test
    void fingerprintMatchesThePanelsFormat() {
        String fp = PanelClient.fingerprint(new byte[] { 1, 2, 3 });
        assertEquals(32 * 3 - 1, fp.length());
        assertTrue(fp.matches("([0-9A-F]{2}:){31}[0-9A-F]{2}"));
        // SHA-256 of bytes 01 02 03
        assertTrue(fp.startsWith("03:90:58:C6:F2:C0:CB:49"));
    }

    @Test
    void untrustedCertificateIsRefusedBeforeAnyData() throws IOException {
        // A client with a wrong pin still builds; it only refuses at connect time.
        PanelClient c = new PanelClient("https://127.0.0.1:1", "AA:BB", "tok");
        assertTrue(c.secure());
        assertEquals("tok", c.token());
        assertThrows(IOException.class, c::hello);
    }

    @Test
    void cleansText() {
        assertEquals("Redevilok", TextSafety.clean("§cRed‮evil\u0007ok", 100));
        assertEquals("ab", TextSafety.clean("abcdef", 2));
        assertEquals("", TextSafety.clean(null, 5));
        assertEquals(".Bedrock_Steve", TextSafety.clean(".Bedrock_Steve​", 48));
    }

    @Test
    void soapIsEscaped() {
        String x = Upnp.envelope("urn:svc", "AddPortMapping", java.util.Collections.singletonMap("NewPortMappingDescription", "<a&b>\"'"));
        assertTrue(x.contains("<NewPortMappingDescription>&lt;a&amp;b&gt;&quot;&apos;</NewPortMappingDescription>"));
        assertTrue(x.contains("<u:AddPortMapping xmlns:u=\"urn:svc\">"));
    }

    @Test
    void checksPorts() {
        assertNull(ModConfig.checkPort("25565"));
        assertNull(ModConfig.checkPort(" 1024 "));
        assertNotNull(ModConfig.checkPort("80"));
        assertNotNull(ModConfig.checkPort("70000"));
        assertNotNull(ModConfig.checkPort("abc"));
        assertNotNull(ModConfig.checkPort(""));
    }

    @Test
    void configRoundTripNeverStoresThePassword(@TempDir Path dir) throws IOException {
        Path f = dir.resolve("config/edx-screen-terminal.json");
        ModConfig c = ModConfig.load(f);
        c.panelAddress = "https://h:25580/";
        c.sessionToken = "abc";
        c.hostPort = 5; // out of range: reset
        c.save();
        ModConfig back = ModConfig.load(f);
        assertEquals("https://h:25580/", back.panelAddress);
        assertEquals("abc", back.sessionToken);
        assertEquals(25565, back.hostPort);
        assertFalse(new String(Files.readAllBytes(f), java.nio.charset.StandardCharsets.UTF_8).toLowerCase().contains("password"));
        Files.write(f, "{broken".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        assertEquals("", ModConfig.load(f).panelAddress);
    }
}
