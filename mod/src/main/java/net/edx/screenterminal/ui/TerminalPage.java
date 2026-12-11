package net.edx.screenterminal.ui;

import net.edx.screenterminal.core.EdxTerminal;
import net.edx.screenterminal.core.ModConfig;
import net.edx.screenterminal.core.PanelClient;
import net.edx.screenterminal.core.TextSafety;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The in-game Server Terminal: log in to an E_DX SCREEN TERMINAL PLUS panel, watch the live
 * console, send commands, start/stop/restart the server and see players and TPS.
 */
public final class TerminalPage extends Page {
    public enum Mode { CONNECTING, FORM, TRUST, MAIN }

    private static final int MAX_LINES = 1000;
    private static final int PAD = 8;
    public static final String NAME = "E_DX SCREEN TERMINAL+";

    private Mode mode = Mode.FORM;
    private String message = "";
    private boolean messageBad;
    private boolean busy;

    private TextField addressBox, userBox, passBox, commandBox;
    private String typedAddress = "", typedUser = "", typedPass = "";
    private String pendingFingerprint = "";
    private boolean pendingChanged;

    private volatile PanelClient client;
    private PanelClient.Me me;
    private String title = "";
    private volatile PanelClient.Status status = new PanelClient.Status();
    private final Deque<PanelClient.Line> lines = new ArrayDeque<PanelClient.Line>();
    private long lastLine;
    private int scroll; // lines up from the bottom
    private final List<String> history = new ArrayList<String>();
    private int historyPos = -1;
    private volatile boolean polling;
    private final Map<String, Button> powerButtons = new HashMap<String, Button>();

    public TerminalPage(Host host) {
        super(host);
        ModConfig c = EdxTerminal.config();
        typedAddress = c.panelAddress;
        typedUser = c.username;
        if (!c.panelAddress.isEmpty() && !c.sessionToken.isEmpty() && !c.trustedFingerprint.isEmpty()) {
            mode = Mode.CONNECTING;
            resume(c);
        }
    }

    // ------------------------------------------------------------------ layout

    @Override
    protected void build() {
        powerButtons.clear();
        addressBox = userBox = passBox = commandBox = null;
        switch (mode) {
            case FORM:
                buildForm();
                break;
            case TRUST:
                buildTrust();
                break;
            case MAIN:
                buildMain();
                break;
            default:
                add(new Button("Cancel", width / 2 - 50, height / 2 + 20, 100, 20, new Runnable() {
                    @Override
                    public void run() {
                        showForm("", false);
                    }
                }));
        }
    }

    private int formLeft() {
        return Math.max(PAD + 10, width / 2 - 140);
    }

    private int formWidth() {
        return Math.min(280, width - 2 * PAD - 20);
    }

    private int formTop() {
        return Math.max(54, height / 2 - 80);
    }

    private void buildForm() {
        int x = formLeft(), w = formWidth(), y = formTop();
        addressBox = add(new TextField(host, x, y + 12, w, 20));
        addressBox.maxLength = 200;
        addressBox.setValue(typedAddress);
        addressBox.hint = "192.168.1.20:25580";
        addressBox.onChange(new TextField.Listener() {
            @Override
            public void changed(String v) {
                typedAddress = v;
            }
        });
        userBox = add(new TextField(host, x, y + 50, w, 20));
        userBox.maxLength = 32;
        userBox.setValue(typedUser);
        userBox.onChange(new TextField.Listener() {
            @Override
            public void changed(String v) {
                typedUser = v;
            }
        });
        passBox = add(new TextField(host, x, y + 88, w, 20));
        passBox.maxLength = 200;
        passBox.password = true;
        passBox.setValue(typedPass);
        passBox.onChange(new TextField.Listener() {
            @Override
            public void changed(String v) {
                typedPass = v;
            }
        });
        Button login = add(new Button(busy ? "Connecting..." : "Log in", x + w - 100, y + 118, 100, 20, new Runnable() {
            @Override
            public void run() {
                login();
            }
        }));
        login.active = !busy;
        add(new Button("Close", x, y + 118, 80, 20, new Runnable() {
            @Override
            public void run() {
                close();
            }
        }));
        focus(typedAddress.isEmpty() ? addressBox : typedUser.isEmpty() ? userBox : passBox);
    }

    private void buildTrust() {
        int x = formLeft(), w = formWidth(), y = height / 2 + 30;
        add(new Button("It matches, trust it", x + w - 150, y, 150, 20, new Runnable() {
            @Override
            public void run() {
                trust();
            }
        }));
        add(new Button("Back", x, y, 80, 20, new Runnable() {
            @Override
            public void run() {
                showForm("", false);
            }
        }));
    }

    private int consoleTop() {
        return 46;
    }

    private int consoleBottom() {
        return height - 44; // room for the message line and the command box below
    }

    private int sideWidth() {
        return width >= 520 ? 130 : 0;
    }

    private void buildMain() {
        boolean power = me != null && me.can("power");
        boolean send = me != null && me.can("console.send");
        int x = PAD + 6;
        String[][] buttons = { { "Start", "start" }, { "Stop", "stop" }, { "Restart", "restart" } };
        for (final String[] b : buttons) {
            Button btn = add(new Button(b[0], x, 22, 54, 18, new Runnable() {
                @Override
                public void run() {
                    power(b[1]);
                }
            }));
            btn.active = power;
            powerButtons.put(b[1], btn);
            x += 58;
        }
        Button tps = add(new Button("Measure TPS", x, 22, 78, 18, new Runnable() {
            @Override
            public void run() {
                call("Measuring", new Call() {
                    @Override
                    public void run(PanelClient pc) throws IOException {
                        pc.measure();
                    }
                });
            }
        }));
        tps.active = send;
        add(new Button("Log out", width - PAD - 60, 22, 60, 18, new Runnable() {
            @Override
            public void run() {
                logout();
            }
        }));
        int right = width - PAD - sideWidth();
        commandBox = add(new TextField(host, PAD + 6, height - 26, right - PAD - 6 - 56, 20));
        commandBox.maxLength = 2000;
        commandBox.hint = send ? "Type a command (no / needed), Enter to send" : "Your account can't send commands";
        commandBox.editable = send;
        Button go = add(new Button("Send", right - 52, height - 26, 52, 20, new Runnable() {
            @Override
            public void run() {
                sendCommand();
            }
        }));
        go.active = send;
        updatePowerButtons();
        focus(commandBox);
    }

    // ------------------------------------------------------------------ actions

    private void say(String msg, boolean bad) {
        message = msg == null ? "" : msg;
        messageBad = bad;
    }

    private void showForm(String msg, boolean bad) {
        polling = false;
        busy = false;
        mode = Mode.FORM;
        say(msg, bad);
        rebuild();
    }

    private void resume(final ModConfig c) {
        busy = true;
        EdxTerminal.background("resume", new Runnable() {
            @Override
            public void run() {
                try {
                    final PanelClient pc = new PanelClient(c.panelAddress, c.trustedFingerprint, c.sessionToken);
                    final String t = pc.hello();
                    final PanelClient.Me m = pc.resume();
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            enterMain(pc, m, t);
                        }
                    });
                } catch (final PanelClient.UntrustedCertificateException e) {
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            askTrust(e);
                        }
                    });
                } catch (final IOException e) {
                    final boolean expired = e instanceof PanelClient.PanelException && ((PanelClient.PanelException) e).loggedOut();
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            showForm(expired ? "Your session ended. Log in again." : e.getMessage(), !expired);
                        }
                    });
                }
            }
        });
    }

    public void login() {
        if (busy) return;
        if (typedUser.trim().isEmpty() || typedPass.isEmpty()) {
            say("Type your panel username and password.", true);
            return;
        }
        busy = true;
        say("Connecting...", false);
        rebuild();
        final String addr = typedAddress, user = typedUser.trim(), pass = typedPass;
        final String pin = EdxTerminal.config().trustedFingerprint;
        EdxTerminal.background("login", new Runnable() {
            @Override
            public void run() {
                try {
                    final PanelClient pc = new PanelClient(addr, pin, null);
                    final String t = pc.hello();
                    final PanelClient.Me m = pc.login(user, pass);
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            typedPass = "";
                            ModConfig c = EdxTerminal.config();
                            c.panelAddress = pc.base().toString();
                            c.username = user;
                            c.sessionToken = pc.token();
                            c.save();
                            enterMain(pc, m, t);
                        }
                    });
                } catch (final PanelClient.UntrustedCertificateException e) {
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            askTrust(e);
                        }
                    });
                } catch (final IOException e) {
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            showForm(e.getMessage(), true);
                        }
                    });
                }
            }
        });
    }

    private void askTrust(PanelClient.UntrustedCertificateException e) {
        busy = false;
        pendingFingerprint = e.fingerprint;
        pendingChanged = e.changed;
        mode = Mode.TRUST;
        say("", false);
        rebuild();
    }

    public void trust() {
        ModConfig c = EdxTerminal.config();
        c.trustedFingerprint = pendingFingerprint;
        c.panelAddress = typedAddress.trim().isEmpty() ? c.panelAddress : typedAddress;
        c.save();
        if (typedPass.isEmpty() && !c.sessionToken.isEmpty()) {
            mode = Mode.CONNECTING;
            rebuild();
            resume(c);
        } else {
            mode = Mode.FORM;
            rebuild();
            login();
        }
    }

    private void enterMain(PanelClient pc, PanelClient.Me m, String t) {
        busy = false;
        client = pc;
        me = m;
        title = TextSafety.clean(t, 80);
        lines.clear();
        lastLine = 0;
        scroll = 0;
        mode = Mode.MAIN;
        say("Logged in as " + m.name() + " (" + m.role() + ").", false);
        rebuild();
        startPolling();
    }

    private void startPolling() {
        polling = true;
        final PanelClient pc = client;
        EdxTerminal.background("poll", new Runnable() {
            @Override
            public void run() {
                int n = 0;
                while (polling && pc == client) {
                    try {
                        final List<PanelClient.Line> fresh = pc.console(lastLine);
                        if (n % 3 == 0) status = pc.status();
                        if (!fresh.isEmpty()) host.runOnMain(new Runnable() {
                            @Override
                            public void run() {
                                addLines(fresh);
                            }
                        });
                    } catch (final PanelClient.PanelException e) {
                        if (e.loggedOut()) {
                            host.runOnMain(new Runnable() {
                                @Override
                                public void run() {
                                    EdxTerminal.config().sessionToken = "";
                                    EdxTerminal.config().save();
                                    showForm("Your session ended. Log in again.", true);
                                }
                            });
                            return;
                        }
                        host.runOnMain(new Runnable() {
                            @Override
                            public void run() {
                                say(e.getMessage(), true);
                            }
                        });
                    } catch (final IOException e) {
                        host.runOnMain(new Runnable() {
                            @Override
                            public void run() {
                                say("Lost the panel: " + e.getMessage() + " (retrying)", true);
                            }
                        });
                    }
                    n++;
                    try {
                        Thread.sleep(1000);
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
        });
    }

    void addLines(List<PanelClient.Line> fresh) {
        for (PanelClient.Line l : fresh) {
            if (l.n() <= lastLine) continue;
            lines.addLast(l);
            lastLine = l.n();
            if (scroll > 0) scroll++;
        }
        while (lines.size() > MAX_LINES) lines.removeFirst();
        if (messageBad && message.startsWith("Lost the panel")) say("", false);
    }

    private void power(final String action) {
        if ("stop".equals(action) || "restart".equals(action)) say("Asked the server to " + action + "...", false);
        call(action, new Call() {
            @Override
            public void run(PanelClient pc) throws IOException {
                pc.power(action);
            }
        });
    }

    private interface Call {
        void run(PanelClient pc) throws IOException;
    }

    private void call(String what, final Call call) {
        final PanelClient pc = client;
        if (pc == null) return;
        EdxTerminal.background(what, new Runnable() {
            @Override
            public void run() {
                try {
                    call.run(pc);
                } catch (final IOException e) {
                    host.runOnMain(new Runnable() {
                        @Override
                        public void run() {
                            say(e.getMessage(), true);
                        }
                    });
                }
            }
        });
    }

    private void sendCommand() {
        if (commandBox == null || !commandBox.editable) return;
        String cmd = commandBox.value().trim();
        if (cmd.isEmpty()) return;
        if (cmd.startsWith("/")) cmd = cmd.substring(1);
        if (history.isEmpty() || !history.get(history.size() - 1).equals(cmd)) history.add(cmd);
        if (history.size() > 100) history.remove(0);
        historyPos = -1;
        commandBox.setValue("");
        scroll = 0;
        final String c = cmd;
        call("send", new Call() {
            @Override
            public void run(PanelClient pc) throws IOException {
                pc.send(c);
            }
        });
    }

    private void logout() {
        polling = false;
        final PanelClient pc = client;
        client = null;
        ModConfig c = EdxTerminal.config();
        c.sessionToken = "";
        c.save();
        if (pc != null) EdxTerminal.background("logout", new Runnable() {
            @Override
            public void run() {
                pc.logout();
            }
        });
        showForm("Logged out.", false);
    }

    @Override
    public boolean key(int key, int mods) {
        if (mode == Mode.MAIN && commandBox != null && focus == commandBox) {
            if (Keys.enter(key)) {
                sendCommand();
                return true;
            }
            if ((key == Keys.UP || key == Keys.DOWN) && !history.isEmpty()) {
                if (key == Keys.UP) historyPos = historyPos < 0 ? history.size() - 1 : Math.max(0, historyPos - 1);
                else historyPos = historyPos < 0 ? -1 : historyPos + 1;
                if (historyPos >= history.size()) historyPos = -1;
                commandBox.setValue(historyPos < 0 ? "" : history.get(historyPos));
                return true;
            }
        }
        if (mode == Mode.FORM && Keys.enter(key) && (focus == null || focus instanceof TextField)) {
            login();
            return true;
        }
        if (mode == Mode.MAIN && (key == Keys.PAGE_UP || key == Keys.PAGE_DOWN)) {
            scrollBy(key == Keys.PAGE_UP ? visibleLines() - 1 : -(visibleLines() - 1));
            return true;
        }
        return super.key(key, mods);
    }

    @Override
    public boolean scroll(double mx, double my, double amount) {
        if (mode == Mode.MAIN && my >= consoleTop() && my <= consoleBottom() && amount != 0) {
            scrollBy((int) Math.signum(amount) * 3);
            return true;
        }
        return false;
    }

    private int visibleLines() {
        return Math.max(1, (consoleBottom() - consoleTop() - 8) / Gfx.LINE);
    }

    private void scrollBy(int delta) {
        scroll = Math.max(0, Math.min(Math.max(0, lines.size() - visibleLines()), scroll + delta));
    }

    @Override
    public void tick() {
        super.tick();
        updatePowerButtons();
    }

    /** Only the buttons that make sense right now, like the web panel. */
    private void updatePowerButtons() {
        if (mode != Mode.MAIN || me == null) return;
        boolean power = me.can("power");
        String st = status.state;
        boolean up = "running".equals(st) || "starting".equals(st);
        setActive("start", power && !up && !"stopping".equals(st));
        setActive("stop", power && up);
        setActive("restart", power && up);
    }

    private void setActive(String action, boolean on) {
        Button b = powerButtons.get(action);
        if (b != null) b.active = on;
    }

    @Override
    public void closed() {
        polling = false;
    }

    // ---- used by the tests and the in-game self-test
    public Mode mode() {
        return mode;
    }

    public String message() {
        return message;
    }

    public int consoleLines() {
        return lines.size();
    }

    public boolean hasLine(String text) {
        for (PanelClient.Line l : lines) if (l.text().contains(text)) return true;
        return false;
    }

    public PanelClient.Status status() {
        return status;
    }

    public void fill(String address, String user, String pass) {
        typedAddress = address;
        typedUser = user;
        typedPass = pass;
        rebuild();
    }

    public void send(String command) {
        if (commandBox != null) {
            commandBox.setValue(command);
            sendCommand();
        }
    }

    public boolean powerActive(String action) {
        Button b = powerButtons.get(action);
        return b != null && b.active;
    }

    // ------------------------------------------------------------------ drawing

    @Override
    protected void drawBackground(Gfx g, int mx, int my) {
        String state = mode == Mode.MAIN ? status.state : "";
        g.fill(0, 0, width, height, Palette.BG);
        g.fill(0, 0, 4, height, mode == Mode.MAIN ? Palette.forState(state) : Palette.ROSE);
        g.fill(4, 0, width, 18, Palette.FRAME);
        g.text(NAME, PAD + 6, 5, Palette.ROSE);
        if (!title.isEmpty() && mode == Mode.MAIN) {
            int tx = PAD + 6 + g.width(NAME) + 10;
            g.text(g.trim("| " + title, Math.max(0, width - tx - 150)), tx, 5, Palette.DIM);
        }
        switch (mode) {
            case CONNECTING:
                g.centred("Connecting to your panel...", width / 2, height / 2 - 10, Palette.INK);
                break;
            case FORM:
                drawForm(g);
                break;
            case TRUST:
                drawTrust(g);
                break;
            default:
                drawMain(g);
        }
        if (!message.isEmpty()) {
            int y = mode == Mode.MAIN ? height - 40 : height - 14;
            g.text(g.trim(message, width - 2 * PAD - 12), PAD + 8, y, messageBad ? Palette.BAD : Palette.DIM);
        }
    }

    private void card(Gfx g, int x1, int y1, int x2, int y2) {
        g.fill(x1, y1, x2, y2, Palette.PANEL);
        g.fill(x1, y1, x2, y1 + 3, Palette.ROSE);
    }

    private void drawForm(Gfx g) {
        int x = formLeft(), w = formWidth(), y = formTop();
        card(g, x - 10, y - 30, x + w + 10, y + 148);
        g.text(g.trim("SERVER TERMINAL - LOG IN TO YOUR PANEL", w), x, y - 20, Palette.ROSE);
        g.text("Panel address", x, y + 2, Palette.DIM);
        g.text("Username", x, y + 40, Palette.DIM);
        g.text("Password (not saved)", x, y + 78, Palette.DIM);
    }

    private void drawTrust(Gfx g) {
        int x = formLeft(), w = formWidth(), y = height / 2 - 70;
        card(g, x - 10, y - 12, x + w + 10, y + 128);
        g.text(pendingChanged ? "THE PANEL'S CERTIFICATE CHANGED" : "CHECK THE PANEL'S CERTIFICATE", x, y, pendingChanged ? Palette.BAD : Palette.ROSE);
        String text = pendingChanged
            ? "This can happen when the panel PC's address changed. If you didn't expect it, someone may be listening in: choose Back."
            : "First connection to this panel. Compare this with the SHA-256 line the panel printed when it started:";
        int ty = y + 14;
        for (String part : g.wrap(text, w)) {
            g.text(part, x, ty, Palette.INK);
            ty += Gfx.LINE;
        }
        ty += 4;
        String fp = pendingFingerprint;
        int cut = fp.lastIndexOf(':', fp.length() / 2) + 1;
        g.text(fp.substring(0, cut), x, ty, Palette.ROSE);
        g.text(fp.substring(cut), x, ty + Gfx.LINE, Palette.ROSE);
    }

    private void drawMain(Gfx g) {
        PanelClient.Status s = status;
        int right = width - PAD - sideWidth();
        String st = s.state.toUpperCase(Locale.ROOT);
        int bw = g.width(st) + 8;
        int sx = width - PAD - 60 - 8 - bw;
        g.fill(sx, 22, sx + bw, 40, Palette.forState(s.state));
        g.text(st, sx + 4, 27, Palette.NIGHT);
        int top = consoleTop(), bottom = consoleBottom();
        g.fill(PAD + 6, top, right, bottom, Palette.CONSOLE);
        g.fill(PAD + 6, top, PAD + 8, bottom, Palette.ROSE);
        int vis = visibleLines();
        int maxW = right - PAD - 6 - 10;
        PanelClient.Line[] arr = lines.toArray(new PanelClient.Line[0]);
        int end = arr.length - scroll;
        int start = Math.max(0, end - vis);
        int y = bottom - 4 - (end - start) * Gfx.LINE;
        for (int i = start; i < end; i++) {
            PanelClient.Line l = arr[i];
            g.text(g.trim(TextSafety.clean(l.text(), 400), maxW), PAD + 12, y, colourFor(l));
            y += Gfx.LINE;
        }
        if (arr.length == 0) g.text("Waiting for the console...", PAD + 12, top + 6, Palette.DIM);
        if (scroll > 0) {
            String more = "↓ " + scroll + " newer lines (scroll down)";
            g.fill(right - g.width(more) - 8, bottom - 13, right, bottom, 0xEE331A26);
            g.text(more, right - g.width(more) - 4, bottom - 11, Palette.ROSE);
        }
        if (sideWidth() > 0) {
            int x = right + 6, x2 = width - PAD;
            card(g, x, top, x2, bottom);
            int ty = top + 8;
            g.text("PLAYERS " + s.players.size() + (s.maxPlayers > 0 ? "/" + s.maxPlayers : ""), x + 6, ty, Palette.ROSE);
            ty += 14;
            int shown = Math.max(1, (bottom - top - 90) / Gfx.LINE);
            for (int i = 0; i < s.players.size() && i < shown; i++) {
                g.text(g.trim(TextSafety.clean(s.players.get(i), 48), x2 - x - 12), x + 6, ty, Palette.INK);
                ty += Gfx.LINE;
            }
            if (s.players.size() > shown) g.text("+" + (s.players.size() - shown) + " more", x + 6, ty, Palette.DIM);
            if (s.players.isEmpty()) g.text("Nobody online", x + 6, ty, Palette.DIM);
            int py = bottom - 60;
            g.text("PERFORMANCE", x + 6, py, Palette.ROSE);
            g.text(s.tps >= 0 ? "TPS " + fmt(s.tps) : "TPS -", x + 6, py + 14, s.tps >= 19 ? Palette.OK : s.tps >= 15 ? Palette.WARN : s.tps >= 0 ? Palette.BAD : Palette.DIM);
            g.text(s.mspt >= 0 ? "MSPT " + fmt(s.mspt) : "MSPT -", x + 6, py + 24, s.mspt < 0 ? Palette.DIM : s.mspt <= 50 ? Palette.OK : Palette.BAD);
            g.text(s.memoryBytes > 0 ? "RAM " + (s.memoryBytes / (1024 * 1024)) + " MB" : "RAM -", x + 6, py + 34, Palette.DIM);
            g.text("Up " + uptime(s.uptime), x + 6, py + 44, Palette.DIM);
        }
    }

    static int colourFor(PanelClient.Line l) {
        String t = l.text();
        if ("panel".equals(l.kind())) return Palette.LILAC;
        if ("cmd".equals(l.kind()) || t.startsWith("> ")) return Palette.ROSE;
        if ("err".equals(l.kind()) || t.contains("ERROR") || t.contains("Exception")) return Palette.BAD;
        if (t.contains("WARN")) return Palette.WARN;
        return Palette.INK;
    }

    private static String fmt(double d) {
        return String.format(Locale.ROOT, "%.1f", d);
    }

    static String uptime(long s) {
        if (s <= 0) return "-";
        if (s < 3600) return (s / 60) + "m";
        return (s / 3600) + "h " + ((s % 3600) / 60) + "m";
    }
}
