package net.edx.screenterminal.ui;

import net.edx.screenterminal.core.EdxTerminal;
import net.edx.screenterminal.core.ModConfig;
import net.edx.screenterminal.core.TextSafety;
import net.edx.screenterminal.core.Upnp;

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
public final class HostPage extends Page {
    private TextField portBox;
    private String portText;
    private boolean useUpnp;
    private boolean cheats;
    private boolean busy;
    private String message = "";
    private boolean messageBad;

    public HostPage(Host host) {
        super(host);
        ModConfig c = EdxTerminal.config();
        portText = String.valueOf(c.hostPort);
        useUpnp = c.hostUseUpnp;
        cheats = c.hostAllowCheats;
    }

    private int left() {
        return Math.max(10, width / 2 - 150);
    }

    private int boxWidth() {
        return Math.min(300, width - 20);
    }

    private int top() {
        return Math.max(30, height / 2 - 90);
    }

    @Override
    protected void build() {
        int x = left(), w = boxWidth(), y = top();
        portBox = null;
        if (!host.worldPublished()) {
            portBox = add(new TextField(host, x, y + 26, 90, 20));
            portBox.maxLength = 5;
            portBox.setValue(portText);
            portBox.onChange(new TextField.Listener() {
                @Override
                public void changed(String v) {
                    portText = v;
                }
            });
            add(new Button("Router forward (UPnP): " + (useUpnp ? "On" : "Off"), x, y + 54, w, 20, new Runnable() {
                @Override
                public void run() {
                    useUpnp = !useUpnp;
                    rebuild();
                }
            }));
            add(new Button("Allow cheats: " + (cheats ? "On" : "Off"), x, y + 78, w, 20, new Runnable() {
                @Override
                public void run() {
                    cheats = !cheats;
                    rebuild();
                }
            }));
            Button open = add(new Button(busy ? "Opening..." : "Open to friends", x + w - 140, y + 110, 140, 20, new Runnable() {
                @Override
                public void run() {
                    open();
                }
            }));
            open.active = !busy;
        } else {
            int by = y + 116;
            final String pub = EdxTerminal.sharedPublic, lan = EdxTerminal.sharedLan;
            final int port = shownPort();
            if (pub != null) add(new Button("Copy internet address", x, by, w / 2 - 2, 20, new Runnable() {
                @Override
                public void run() {
                    copy(pub + ":" + port);
                }
            }));
            if (lan != null) {
                int bx = pub != null ? x + w / 2 + 2 : x, bw = pub != null ? w / 2 - 2 : w;
                add(new Button("Copy home address", bx, by, bw, 20, new Runnable() {
                    @Override
                    public void run() {
                        copy(lan + ":" + port);
                    }
                }));
            }
            if (EdxTerminal.upnp().hasMappings()) add(new Button("Remove the router forward now", x, by + 24, w, 20, new Runnable() {
                @Override
                public void run() {
                    EdxTerminal.background("unmap", new Runnable() {
                        @Override
                        public void run() {
                            EdxTerminal.upnp().unmapAll();
                            host.runOnMain(new Runnable() {
                                @Override
                                public void run() {
                                    EdxTerminal.sharedPublic = null;
                                    EdxTerminal.routerNote = "Router forward removed. Friends on your home network can still join.";
                                    rebuild();
                                }
                            });
                        }
                    });
                }
            }));
        }
        add(new Button("Back", x, y + 170, 80, 20, new Runnable() {
            @Override
            public void run() {
                close();
            }
        }));
    }

    private void copy(String text) {
        host.copyToClipboard(text);
        say("Copied " + text, false);
    }

    private void say(String m, boolean bad) {
        message = m;
        messageBad = bad;
    }

    // ---- used by the tests and the in-game test
    public void setPortText(String port) {
        portText = port;
        if (portBox != null) portBox.setValue(port);
    }

    public void setUseUpnp(boolean on) {
        useUpnp = on;
        rebuild();
    }

    public void openToFriends() {
        open();
    }

    public String message() {
        return message;
    }

    public boolean messageBad() {
        return messageBad;
    }

    private void open() {
        String err = ModConfig.checkPort(portText);
        if (err != null) {
            say(err, true);
            return;
        }
        if (!host.worldOpen()) {
            say("Open a singleplayer world first.", true);
            return;
        }
        final int port = Integer.parseInt(portText.trim());
        ModConfig c = EdxTerminal.config();
        c.hostPort = port;
        c.hostUseUpnp = useUpnp;
        c.hostAllowCheats = cheats;
        c.save();
        if (!host.publishWorld(cheats, port)) {
            say("Couldn't open on port " + port + ". Something else may be using it; try another port.", true);
            return;
        }
        EdxTerminal.sharedPort = port;
        EdxTerminal.sharedLan = lanAddress();
        EdxTerminal.sharedPublic = null;
        EdxTerminal.routerNote = useUpnp ? "Asking your router to forward port " + port + "..." : "Router forward is off: forward TCP port " + port + " by hand for friends outside your home.";
        say("Friends can join now: give them the address above.", false);
        if (useUpnp) {
            busy = true;
            EdxTerminal.background("upnp", new Runnable() {
                @Override
                public void run() {
                    Upnp u = EdxTerminal.upnp();
                    String pub = null, note;
                    try {
                        u.map(port, false, "Minecraft world");
                        pub = u.publicIp();
                        Upnp.Gateway gw = u.findGateway();
                        if (gw.localAddress() != null) EdxTerminal.sharedLan = gw.localAddress();
                        note = "Router \"" + TextSafety.clean(gw.name(), 60) + "\" is forwarding port " + port + ". It's removed when you close the world.";
                        if (pub == null) note += " The router didn't share your public IP; search \"what is my IP\" to find it.";
                        else if (isCgnat(pub)) note += " Your provider shares one public IP between homes (CGNAT), so friends outside probably can't connect; try a tunnel mod such as e4mc.";
                    } catch (IOException e) {
                        note = e.getMessage() + " Friends on your home network can still join. For the internet, forward TCP port " + port + " in your router or use a tunnel mod such as e4mc.";
                    }
                    final String finalPub = pub, finalNote = note;
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            busy = false;
                            EdxTerminal.sharedPublic = finalPub;
                            EdxTerminal.routerNote = finalNote;
                            rebuild();
                        }
                    });
                }
            });
        }
        rebuild();
    }

    /** 100.64.0.0/10 is the shared range providers use for carrier-grade NAT. */
    public static boolean isCgnat(String ip) {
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

    private int shownPort() {
        return EdxTerminal.sharedPort > 0 ? EdxTerminal.sharedPort : host.worldPort();
    }

    @Override
    protected void drawBackground(Gfx g, int mx, int my) {
        int x = left(), w = boxWidth(), y = top();
        boolean pub = host.worldPublished();
        g.fill(0, 0, width, height, Palette.BG);
        g.fill(0, 0, 4, height, pub ? Palette.ROSE : Palette.FOG);
        g.fill(x - 10, y - 12, x + w + 10, y + 196, Palette.PANEL);
        g.fill(x - 10, y - 12, x + w + 10, y - 9, Palette.ROSE);
        g.text("HOST FOR FRIENDS", x, y - 2, Palette.ROSE);
        if (!pub) {
            g.text(g.trim("Port (friends type this after your address)", w), x, y + 14, Palette.DIM);
        } else {
            int ty = y + 14;
            List<String> rows = new ArrayList<String>();
            rows.add("Your world is open on port " + shownPort() + ".");
            if (EdxTerminal.sharedLan != null) rows.add("Home network: " + EdxTerminal.sharedLan + ":" + shownPort());
            if (EdxTerminal.sharedPublic != null) rows.add("Internet: " + EdxTerminal.sharedPublic + ":" + shownPort());
            for (String r : rows) {
                g.text(g.trim(r, w), x, ty, r.startsWith("Internet") ? Palette.ROSE : Palette.INK);
                ty += 12;
            }
            String note = EdxTerminal.routerNote;
            if (note != null) {
                for (String part : g.wrap(note, w)) {
                    if (ty > y + 110) break;
                    g.text(part, x, ty, Palette.DIM);
                    ty += Gfx.LINE;
                }
            }
        }
        if (!message.isEmpty()) {
            int my2 = y + 150;
            for (String part : g.wrap(message, w)) {
                g.text(part, x, my2, messageBad ? Palette.BAD : Palette.OK);
                my2 += Gfx.LINE;
            }
        }
    }
}
