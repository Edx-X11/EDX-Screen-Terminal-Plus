package net.edx.screenterminal.gametest;

import net.edx.screenterminal.client.EdxTerminalClient;
import net.edx.screenterminal.client.HostScreen;
import net.edx.screenterminal.client.TerminalScreen;
import net.edx.screenterminal.core.ModConfig;
import net.edx.screenterminal.core.PanelClient;
import net.fabricmc.fabric.api.client.gametest.v1.FabricClientGameTest;
import net.fabricmc.fabric.api.client.gametest.v1.context.ClientGameTestContext;
import net.fabricmc.fabric.api.client.gametest.v1.context.TestSingleplayerContext;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.PauseScreen;

/**
 * Runs inside a real Minecraft client (CI uses a virtual screen). Opens every screen of the mod,
 * logs in to the test panel CI started, opens a world to friends, and saves screenshots.
 */
public final class ScreensGameTest implements FabricClientGameTest {
    @Override
    public void runTest(ClientGameTestContext context) {
        // 1. The Server Terminal's log-in form from the title screen
        context.runOnClient(client -> client.gui.setScreen(new TerminalScreen(client.gui.screen())));
        context.waitTicks(5);
        context.takeScreenshot("edx-1-terminal-login");
        check(context.computeOnClient(client -> client.gui.screen() instanceof TerminalScreen), "terminal screen opens");

        // 2. Logged in to a real panel (CI starts one and sets EDX_PANEL_URL)
        String url = System.getenv("EDX_PANEL_URL");
        if (url != null && !url.isBlank()) {
            String fp;
            try {
                new PanelClient(url, null, null).hello();
                throw new AssertionError("an untrusted certificate must be refused");
            } catch (PanelClient.UntrustedCertificateException e) {
                fp = e.fingerprint;
            } catch (java.io.IOException e) {
                throw new AssertionError("panel unreachable: " + e.getMessage(), e);
            }
            String token;
            try {
                PanelClient pc = new PanelClient(url, fp, null);
                pc.hello();
                pc.login("ModTester", "mod tester password 1");
                pc.power("start");
                Thread.sleep(2500);
                pc.send("join .Odd_Name");
                pc.send("tps");
                Thread.sleep(500);
                token = pc.token();
            } catch (Exception e) {
                throw new AssertionError("panel login failed: " + e.getMessage(), e);
            }
            ModConfig c = EdxTerminalClient.config();
            // A certificate that doesn't match the trusted one must stop and ask
            c.panelAddress = url;
            c.trustedFingerprint = "AA:BB:CC";
            c.sessionToken = token;
            c.save();
            context.runOnClient(client -> client.gui.setScreen(new TerminalScreen(null)));
            context.waitTicks(40);
            context.takeScreenshot("edx-2a-certificate-changed");
            check(context.computeOnClient(client -> client.gui.screen() instanceof TerminalScreen t && t.isTrustPromptForTest()), "changed certificate asks first");
            c.trustedFingerprint = fp;
            c.sessionToken = token;
            c.username = "ModTester";
            c.save();
            context.runOnClient(client -> client.gui.setScreen(new TerminalScreen(null)));
            context.waitTicks(100); // resume + a few polls
            context.takeScreenshot("edx-2-terminal-live");
            check(context.computeOnClient(client -> client.gui.screen() instanceof TerminalScreen t && t.isLoggedInForTest()), "terminal resumes the saved session");
            check(context.computeOnClient(client -> ((TerminalScreen) client.gui.screen()).consoleLinesForTest() > 0), "console lines arrive");
            context.runOnClient(client -> ((TerminalScreen) client.gui.screen()).sendForTest("list"));
            context.waitTicks(40);
            context.takeScreenshot("edx-3-terminal-command");
        }
        context.runOnClient(client -> client.gui.setScreen(null));

        // 3. A singleplayer world: the pause menu gets "Host for friends"
        try (TestSingleplayerContext world = context.worldBuilder().create()) {
            world.getConnection().waitForChunksRender();
            context.runOnClient(client -> client.gui.setScreen(new PauseScreen(true)));
            context.waitTicks(5);
            context.takeScreenshot("edx-4-pause-menu");
            check(context.computeOnClient(client -> {
                for (AbstractWidget w : Screens.getWidgets(client.gui.screen())) {
                    if (w.getMessage().getString().equals("Host for friends")) return true;
                }
                return false;
            }), "pause menu has Host for friends");

            context.runOnClient(client -> client.gui.setScreen(new HostScreen(client.gui.screen())));
            context.waitTicks(5);
            context.takeScreenshot("edx-5-host-form");
            context.runOnClient(client -> {
                HostScreen h = (HostScreen) client.gui.screen();
                h.setPortText("25599");
                h.setUseUpnp(false); // no router in CI
                h.openToFriends();
            });
            context.waitTicks(20);
            context.takeScreenshot("edx-6-host-open");
            check(context.computeOnClient(client -> client.getSingleplayerServer() != null && client.getSingleplayerServer().isPublished()), "world is open to friends");
            check(context.computeOnClient(client -> client.getSingleplayerServer().getPort()) == 25599, "on the chosen port");
            check(HostScreen.sharedPort() == 25599, "host screen remembers the port");
            context.runOnClient(client -> client.gui.setScreen(null));
        }
        check(HostScreen.sharedPort() == 0, "sharing is forgotten when the world closes");
    }

    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Failed: " + what);
        EdxTerminalClient.LOG.info("[gametest] ok: {}", what);
    }
}
