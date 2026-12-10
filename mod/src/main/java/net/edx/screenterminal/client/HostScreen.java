package net.edx.screenterminal.client;

import net.edx.screenterminal.core.ModConfig;
import net.edx.screenterminal.core.TextSafety;
import net.edx.screenterminal.core.Upnp;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.server.IntegratedServer;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * "Host for friends": opens the singleplayer world to other players on a chosen port, asks the
 * router to forward that port (UPnP) and shows the address to hand out. The forward is removed
 * when the world closes.
 */
public final class HostScreen extends Screen {
    private static volatile String sharedLan;
    private static volatile String sharedPublic;
    private static volatile int sharedPort;
    private static volatile String routerNote;

    private final Screen parent;
    private EditBox portBox;
    private String portText;
    private boolean useUpnp;
    private boolean cheats;
    private boolean busy;
    private String message = "";
    private boolean messageBad;

    public HostScreen(Screen parent) {
        super(Component.translatable("edx_screen_terminal.host.title"));
        this.parent = parent;
        ModConfig c = EdxTerminalClient.config();
        portText = String.valueOf(c.hostPort);
        useUpnp = c.hostUseUpnp;
        cheats = c.hostAllowCheats;
    }

    static void forgetSharing() {
        sharedLan = null;
        sharedPublic = null;
        sharedPort = 0;
        routerNote = null;
    }

    private IntegratedServer server() {
        return minecraft == null ? null : minecraft.getSingleplayerServer();
    }

    private boolean published() {
        IntegratedServer s = server();
        return s != null && s.isPublished();
    }

    private int left() {
        return Math.max(10, width / 2 - 150);
    }

    private int boxWidth() {
        return Math.min(300, width - 20);
    }

    @Override
    protected void init() {
        clearWidgets();
        int x = left(), w = boxWidth(), y = Math.max(30, height / 2 - 90);
        if (!published()) {
            portBox = new EditBox(font, x, y + 26, 90, 20, Component.literal("Port"));
            portBox.setMaxLength(5);
            portBox.setValue(portText);
            portBox.setResponder(v -> portText = v);
            addRenderableWidget(portBox);
            addRenderableWidget(Button.builder(Component.literal("Router forward (UPnP): " + (useUpnp ? "On" : "Off")), b -> {
                useUpnp = !useUpnp;
                init();
            }).bounds(x, y + 54, w, 20).build());
            addRenderableWidget(Button.builder(Component.literal("Allow cheats: " + (cheats ? "On" : "Off")), b -> {
                cheats = !cheats;
                init();
            }).bounds(x, y + 78, w, 20).build());
            Button open = Button.builder(Component.literal(busy ? "Opening..." : "Open to friends"), b -> open()).bounds(x + w - 140, y + 110, 140, 20).build();
            open.active = !busy;
            addRenderableWidget(open);
        } else {
            int by = y + 116;
            if (sharedPublic != null) {
                addRenderableWidget(Button.builder(Component.literal("Copy internet address"), b -> copy(sharedPublic + ":" + sharedPort)).bounds(x, by, w / 2 - 2, 20).build());
            }
            if (sharedLan != null) {
                int bx = sharedPublic != null ? x + w / 2 + 2 : x, bw = sharedPublic != null ? w / 2 - 2 : w;
                addRenderableWidget(Button.builder(Component.literal("Copy home address"), b -> copy(sharedLan + ":" + sharedPort)).bounds(bx, by, bw, 20).build());
            }
            if (EdxTerminalClient.upnp().hasMappings()) {
                addRenderableWidget(Button.builder(Component.literal("Remove the router forward now"), b -> {
                    EdxTerminalClient.background("unmap", () -> {
                        EdxTerminalClient.upnp().unmapAll();
                        EdxTerminalClient.onMain(() -> {
                            sharedPublic = null;
                            routerNote = "Router forward removed. Friends on your home network can still join.";
                            init();
                        });
                    });
                }).bounds(x, by + 24, w, 20).build());
            }
        }
        addRenderableWidget(Button.builder(Component.literal("Back"), b -> onClose()).bounds(x, y + 170, 80, 20).build());
    }

    private void copy(String text) {
        if (minecraft != null) {
            minecraft.keyboardHandler.setClipboard(text);
            say("Copied " + text, false);
        }
    }

    private void say(String m, boolean bad) {
        message = m;
        messageBad = bad;
    }

    // ---- used by the in-game test (and harmless otherwise)
    public void setPortText(String port) {
        portText = port;
        if (portBox != null) portBox.setValue(port);
    }

    public void setUseUpnp(boolean on) {
        useUpnp = on;
        init();
    }

    public void openToFriends() {
        open();
    }

    public static int sharedPort() {
        return sharedPort;
    }

    private void open() {
        String err = ModConfig.checkPort(portText);
        if (err != null) {
            say(err, true);
            return;
        }
        IntegratedServer s = server();
        if (s == null || minecraft == null || minecraft.gameMode == null) {
            say("Open a singleplayer world first.", true);
            return;
        }
        int port = Integer.parseInt(portText.trim());
        ModConfig c = EdxTerminalClient.config();
        c.hostPort = port;
        c.hostUseUpnp = useUpnp;
        c.hostAllowCheats = cheats;
        c.save();
        if (!s.publishServer(lanScope(), cheats, port)) {
            say("Couldn't open on port " + port + ". Something else may be using it; try another port.", true);
            return;
        }
        sharedPort = port;
        sharedLan = lanAddress();
        sharedPublic = null;
        routerNote = useUpnp ? "Asking your router to forward port " + port + "..." : "Router forward is off: forward TCP port " + port + " by hand for friends outside your home.";
        say("Friends can join now: give them the address above.", false);
        if (useUpnp) {
            busy = true;
            EdxTerminalClient.background("upnp", () -> {
                Upnp u = EdxTerminalClient.upnp();
                String pub = null, note;
                try {
                    u.map(port, false, "Minecraft world");
                    pub = u.publicIp();
                    Upnp.Gateway gw = u.findGateway();
                    if (gw.localAddress() != null) sharedLan = gw.localAddress();
                    note = "Router \"" + TextSafety.clean(gw.name(), 60) + "\" is forwarding port " + port + ". It's removed when you close the world.";
                    if (pub == null) note += " The router didn't share your public IP; search \"what is my IP\" to find it.";
                    else if (isCgnat(pub)) note += " Your provider shares one public IP between homes (CGNAT), so friends outside probably can't connect; try a tunnel mod such as e4mc.";
                } catch (IOException e) {
                    note = e.getMessage() + " Friends on your home network can still join. For the internet, forward TCP port " + port + " in your router or use a tunnel mod such as e4mc.";
                }
                String finalPub = pub, finalNote = note;
                EdxTerminalClient.onMain(() -> {
                    busy = false;
                    sharedPublic = finalPub;
                    routerNote = finalNote;
                    init();
                });
            });
        }
        init();
    }

    /** The "open to other players" scope (LAN, which UPnP then extends to the internet). */
    static MinecraftServer.MultiplayerScope lanScope() {
        return MinecraftServer.MultiplayerScope.LAN;
    }

    /** 100.64.0.0/10 is the shared range providers use for carrier-grade NAT. */
    static boolean isCgnat(String ip) {
        String[] p = ip.split("\\.");
        if (p.length != 4) return false;
        try {
            int a = Integer.parseInt(p[0]), b = Integer.parseInt(p[1]);
            return a == 100 && b >= 64 && b <= 127;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    /** This PC's address on the home network (first private IPv4 on a working adapter). */
    static String lanAddress() {
        try {
            List<NetworkInterface> list = Collections.list(NetworkInterface.getNetworkInterfaces());
            for (NetworkInterface ni : list) {
                if (!ni.isUp() || ni.isLoopback() || ni.isVirtual()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) return a.getHostAddress();
                }
            }
        } catch (Exception ignored) {
            // no adapters to read
        }
        return null;
    }

    @Override
    public void onClose() {
        if (minecraft != null) minecraft.gui.setScreen(parent);
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor g, int mouseX, int mouseY, float partialTick) {
        int x = left(), w = boxWidth(), y = Math.max(30, height / 2 - 90);
        g.fill(0, 0, width, height, Palette.BG);
        g.fill(0, 0, 4, height, published() ? Palette.ROSE : Palette.FOG);
        g.fill(x - 10, y - 12, x + w + 10, y + 196, Palette.PANEL);
        g.fill(x - 10, y - 12, x + w + 10, y - 9, Palette.ROSE);
        g.text(font, Component.literal("HOST FOR FRIENDS"), x, y - 2, Palette.ROSE, false);
        if (!published()) {
            g.text(font, Component.literal("Port (friends type this after your address)"), x, y + 14, Palette.DIM, false);
        } else {
            int ty = y + 14;
            List<String> rows = new ArrayList<>();
            rows.add("Your world is open on port " + sharedPortOrServer() + ".");
            if (sharedLan != null) rows.add("Home network: " + sharedLan + ":" + sharedPortOrServer());
            if (sharedPublic != null) rows.add("Internet: " + sharedPublic + ":" + sharedPortOrServer());
            for (String r : rows) {
                g.text(font, Component.literal(r), x, ty, r.startsWith("Internet") ? Palette.ROSE : Palette.INK, false);
                ty += 12;
            }
            if (routerNote != null) {
                for (var part : font.split(Component.literal(routerNote), w)) {
                    if (ty > y + 110) break;
                    g.text(font, part, x, ty, Palette.DIM, false);
                    ty += 10;
                }
            }
        }
        if (!message.isEmpty()) {
            int my = y + 150;
            for (var part : font.split(Component.literal(message), w)) {
                g.text(font, part, x, my, messageBad ? Palette.BAD : Palette.OK, false);
                my += 10;
            }
        }
        super.extractRenderState(g, mouseX, mouseY, partialTick);
    }

    private int sharedPortOrServer() {
        IntegratedServer s = server();
        return sharedPort > 0 ? sharedPort : s != null ? s.getPort() : 0;
    }
}
