package net.edx.screenterminal.client;

import net.edx.screenterminal.core.ModConfig;
import net.edx.screenterminal.core.PanelClient;
import net.edx.screenterminal.core.TextSafety;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;

/**
 * The in-game Server Terminal: log in to an E_DX SCREEN TERMINAL PLUS panel, watch the live
 * console, send commands, start/stop/restart the server and see players and TPS.
 */
public final class TerminalScreen extends Screen {
    private enum Mode { CONNECTING, FORM, TRUST, MAIN }

    private static final int MAX_LINES = 1000;
    private static final int PAD = 8;

    private final Screen parent;
    private Mode mode = Mode.FORM;
    private String message = "";
    private boolean messageBad;
    private boolean busy;

    // form
    private EditBox addressBox;
    private EditBox userBox;
    private EditBox passBox;
    private String typedAddress = "";
    private String typedUser = "";
    private String typedPass = "";
    private String pendingFingerprint = "";
    private boolean pendingChanged;

    // main
    private PanelClient client;
    private PanelClient.Me me;
    private String title = "";
    private volatile PanelClient.Status status = new PanelClient.Status();
    private final Deque<PanelClient.Line> lines = new ArrayDeque<>();
    private long lastLine;
    private int scroll; // lines up from the bottom
    private EditBox commandBox;
    private final List<String> history = new ArrayList<>();
    private int historyPos = -1;
    private volatile boolean polling;
    private int tick;
    private final java.util.Map<String, Button> powerButtons = new java.util.HashMap<>();

    public TerminalScreen(Screen parent) {
        super(Component.translatable("edx_screen_terminal.title"));
        this.parent = parent;
        ModConfig c = EdxTerminalClient.config();
        typedAddress = c.panelAddress;
        typedUser = c.username;
        if (!c.panelAddress.isEmpty() && !c.sessionToken.isEmpty() && !c.trustedFingerprint.isEmpty()) {
            mode = Mode.CONNECTING;
            resume(c);
        }
    }

    // ------------------------------------------------------------------ layout

    @Override
    protected void init() {
        clearWidgets();
        switch (mode) {
            case FORM -> initForm();
            case TRUST -> initTrust();
            case MAIN -> initMain();
            case CONNECTING -> addRenderableWidget(Button.builder(Component.literal("Cancel"), b -> showForm("", false)).bounds(width / 2 - 50, height / 2 + 20, 100, 20).build());
        }
    }

    private int formLeft() {
        return Math.max(PAD, width / 2 - 140);
    }

    private void initForm() {
        int x = formLeft(), w = Math.min(280, width - 2 * PAD), y = Math.max(54, height / 2 - 80);
        addressBox = new EditBox(font, x, y + 12, w, 20, Component.literal("Panel address"));
        addressBox.setMaxLength(200);
        addressBox.setValue(typedAddress);
        addressBox.setHint(Component.literal("192.168.1.20:25580"));
        addressBox.setResponder(v -> typedAddress = v);
        userBox = new EditBox(font, x, y + 50, w, 20, Component.literal("Username"));
        userBox.setMaxLength(32);
        userBox.setValue(typedUser);
        userBox.setResponder(v -> typedUser = v);
        passBox = new PasswordBox(font, x, y + 88, w, 20, Component.literal("Password"));
        passBox.setMaxLength(200);
        passBox.setValue(typedPass);
        passBox.setResponder(v -> typedPass = v);
        addRenderableWidget(addressBox);
        addRenderableWidget(userBox);
        addRenderableWidget(passBox);
        Button login = Button.builder(Component.literal(busy ? "Connecting..." : "Log in"), b -> login()).bounds(x + w - 100, y + 118, 100, 20).build();
        login.active = !busy;
        addRenderableWidget(login);
        addRenderableWidget(Button.builder(Component.literal("Close"), b -> onClose()).bounds(x, y + 118, 80, 20).build());
        setInitialFocus(typedAddress.isEmpty() ? addressBox : typedUser.isEmpty() ? userBox : passBox);
    }

    private void initTrust() {
        int x = formLeft(), w = Math.min(280, width - 2 * PAD), y = height / 2 + 30;
        addRenderableWidget(Button.builder(Component.literal("It matches, trust it"), b -> trust()).bounds(x + w - 150, y, 150, 20).build());
        addRenderableWidget(Button.builder(Component.literal("Back"), b -> showForm("", false)).bounds(x, y, 80, 20).build());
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

    private void initMain() {
        boolean power = me != null && me.can("power");
        boolean send = me != null && me.can("console.send");
        int x = PAD + 6;
        String[][] buttons = { { "Start", "start" }, { "Stop", "stop" }, { "Restart", "restart" } };
        powerButtons.clear();
        for (String[] b : buttons) {
            Button btn = Button.builder(Component.literal(b[0]), w -> power(b[1])).bounds(x, 22, 54, 18).build();
            btn.active = power;
            powerButtons.put(b[1], btn);
            addRenderableWidget(btn);
            x += 58;
        }
        Button tps = Button.builder(Component.literal("Measure TPS"), b -> run("Measuring", () -> client.measure())).bounds(x, 22, 78, 18).build();
        tps.active = send;
        addRenderableWidget(tps);
        addRenderableWidget(Button.builder(Component.literal("Log out"), b -> logout()).bounds(width - PAD - 60, 22, 60, 18).build());

        int right = width - PAD - sideWidth();
        commandBox = new EditBox(font, PAD + 6, height - 26, right - PAD - 6 - 56, 20, Component.literal("Command"));
        commandBox.setMaxLength(2000);
        commandBox.setHint(Component.literal(send ? "Type a command (no / needed), Enter to send" : "Your account can't send commands"));
        commandBox.setEditable(send);
        addRenderableWidget(commandBox);
        Button go = Button.builder(Component.literal("Send"), b -> sendCommand()).bounds(right - 52, height - 26, 52, 20).build();
        go.active = send;
        addRenderableWidget(go);
        setInitialFocus(commandBox);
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

    private void rebuild() {
        if (minecraft != null) init();
    }

    private void resume(ModConfig c) {
        busy = true;
        EdxTerminalClient.background("resume", () -> {
            try {
                PanelClient pc = new PanelClient(c.panelAddress, c.trustedFingerprint, c.sessionToken);
                String t = pc.hello();
                PanelClient.Me m = pc.resume();
                EdxTerminalClient.onMain(() -> enterMain(pc, m, t));
            } catch (PanelClient.UntrustedCertificateException e) {
                EdxTerminalClient.onMain(() -> askTrust(e));
            } catch (IOException e) {
                boolean expired = e instanceof PanelClient.PanelException pe && pe.loggedOut();
                EdxTerminalClient.onMain(() -> showForm(expired ? "Your session ended. Log in again." : e.getMessage(), !expired));
            }
        });
    }

    private void login() {
        if (busy) return;
        if (typedUser.isBlank() || typedPass.isEmpty()) {
            say("Type your panel username and password.", true);
            return;
        }
        busy = true;
        say("Connecting...", false);
        rebuild();
        String addr = typedAddress, user = typedUser.trim(), pass = typedPass;
        String pin = EdxTerminalClient.config().trustedFingerprint;
        EdxTerminalClient.background("login", () -> {
            try {
                PanelClient pc = new PanelClient(addr, pin, null);
                String t = pc.hello();
                PanelClient.Me m = pc.login(user, pass);
                EdxTerminalClient.onMain(() -> {
                    typedPass = "";
                    ModConfig c = EdxTerminalClient.config();
                    c.panelAddress = pc.base().toString();
                    c.username = user;
                    c.sessionToken = pc.token();
                    c.save();
                    enterMain(pc, m, t);
                });
            } catch (PanelClient.UntrustedCertificateException e) {
                EdxTerminalClient.onMain(() -> askTrust(e));
            } catch (IOException e) {
                EdxTerminalClient.onMain(() -> showForm(e.getMessage(), true));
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

    private void trust() {
        ModConfig c = EdxTerminalClient.config();
        c.trustedFingerprint = pendingFingerprint;
        c.panelAddress = typedAddress.isBlank() ? c.panelAddress : typedAddress;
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
        PanelClient pc = client;
        EdxTerminalClient.background("poll", () -> {
            int n = 0;
            while (polling && pc == client) {
                try {
                    List<PanelClient.Line> fresh = pc.console(lastLine);
                    if (n % 3 == 0) {
                        PanelClient.Status s = pc.status();
                        status = s;
                    }
                    if (!fresh.isEmpty()) EdxTerminalClient.onMain(() -> addLines(fresh));
                } catch (PanelClient.PanelException e) {
                    if (e.loggedOut()) {
                        EdxTerminalClient.onMain(() -> {
                            EdxTerminalClient.config().sessionToken = "";
                            EdxTerminalClient.config().save();
                            showForm("Your session ended. Log in again.", true);
                        });
                        return;
                    }
                    EdxTerminalClient.onMain(() -> say(e.getMessage(), true));
                } catch (IOException e) {
                    EdxTerminalClient.onMain(() -> say("Lost the panel: " + e.getMessage() + " (retrying)", true));
                }
                n++;
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException e) {
                    return;
                }
            }
        });
    }

    private void addLines(List<PanelClient.Line> fresh) {
        for (PanelClient.Line l : fresh) {
            if (l.n() <= lastLine) continue;
            lines.addLast(l);
            lastLine = l.n();
            if (scroll > 0) scroll++;
        }
        while (lines.size() > MAX_LINES) lines.removeFirst();
        if (messageBad && message.startsWith("Lost the panel")) say("", false);
    }

    private void power(String action) {
        if ("stop".equals(action) || "restart".equals(action)) say("Asked the server to " + action + "...", false);
        run(action, () -> client.power(action));
    }

    private interface Call {
        void run() throws IOException;
    }

    private void run(String what, Call call) {
        PanelClient pc = client;
        if (pc == null) return;
        EdxTerminalClient.background(what, () -> {
            try {
                call.run();
            } catch (IOException e) {
                EdxTerminalClient.onMain(() -> say(e.getMessage(), true));
            }
        });
    }

    private void sendCommand() {
        if (commandBox == null) return;
        String cmd = commandBox.getValue().trim();
        if (cmd.isEmpty()) return;
        if (cmd.startsWith("/")) cmd = cmd.substring(1);
        if (history.isEmpty() || !history.get(history.size() - 1).equals(cmd)) history.add(cmd);
        if (history.size() > 100) history.remove(0);
        historyPos = -1;
        commandBox.setValue("");
        scroll = 0;
        String c = cmd;
        run("send", () -> client.send(c));
    }

    private void logout() {
        polling = false;
        PanelClient pc = client;
        client = null;
        ModConfig c = EdxTerminalClient.config();
        c.sessionToken = "";
        c.save();
        if (pc != null) EdxTerminalClient.background("logout", pc::logout);
        showForm("Logged out.", false);
    }

    @Override
    public boolean keyPressed(KeyEvent event) {
        int key = event.key();
        boolean enter = key == Keys.ENTER || key == Keys.KP_ENTER;
        if (mode == Mode.MAIN && commandBox != null && commandBox.isFocused()) {
            if (enter) {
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
        if (mode == Mode.FORM && enter) {
            login();
            return true;
        }
        if (mode == Mode.MAIN && (key == Keys.PAGE_UP || key == Keys.PAGE_DOWN)) {
            scrollBy(key == Keys.PAGE_UP ? visibleLines() - 1 : -(visibleLines() - 1));
            return true;
        }
        return super.keyPressed(event);
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double scrollX, double scrollY) {
        if (mode == Mode.MAIN && mouseY >= consoleTop() && mouseY <= consoleBottom()) {
            scrollBy((int) Math.signum(scrollY) * 3);
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, scrollX, scrollY);
    }

    private int visibleLines() {
        return Math.max(1, (consoleBottom() - consoleTop() - 8) / 10);
    }

    private void scrollBy(int delta) {
        scroll = Math.max(0, Math.min(Math.max(0, lines.size() - visibleLines()), scroll + delta));
    }

    @Override
    public void tick() {
        super.tick();
        tick++;
        if (mode == Mode.MAIN && me != null) {
            // Only the buttons that make sense right now, like the web panel
            boolean power = me.can("power");
            String st = status.state;
            boolean up = "running".equals(st) || "starting".equals(st);
            setActive("start", power && !up && !"stopping".equals(st));
            setActive("stop", power && up);
            setActive("restart", power && up);
        }
    }

    private void setActive(String action, boolean on) {
        Button b = powerButtons.get(action);
        if (b != null) b.active = on;
    }

    @Override
    public void onClose() {
        polling = false;
        if (minecraft != null) minecraft.gui.setScreen(parent);
    }

    @Override
    public void removed() {
        polling = false;
        super.removed();
    }

    // ---- used by the in-game test
    public boolean isLoggedInForTest() {
        return mode == Mode.MAIN && client != null;
    }

    public boolean isTrustPromptForTest() {
        return mode == Mode.TRUST;
    }

    public int consoleLinesForTest() {
        return lines.size();
    }

    public void sendForTest(String command) {
        if (commandBox != null) {
            commandBox.setValue(command);
            sendCommand();
        }
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }

    // ------------------------------------------------------------------ drawing

    @Override
    public void extractRenderState(GuiGraphicsExtractor g, int mouseX, int mouseY, float partialTick) {
        String state = mode == Mode.MAIN ? status.state : "";
        g.fill(0, 0, width, height, Palette.BG);
        g.fill(0, 0, 4, height, mode == Mode.MAIN ? Palette.forState(state) : Palette.ROSE);
        g.fill(4, 0, width, 18, 0xFF0F080C);
        g.text(font, Component.literal("E_DX SCREEN TERMINAL+"), PAD + 6, 5, Palette.ROSE, false);
        if (!title.isEmpty() && mode == Mode.MAIN) {
            int tx = PAD + 6 + font.width("E_DX SCREEN TERMINAL+") + 10;
            g.text(font, Component.literal(font.plainSubstrByWidth("| " + title, Math.max(0, width - tx - 150))), tx, 5, Palette.DIM, false);
        }
        switch (mode) {
            case CONNECTING -> centred(g, "Connecting to your panel...", height / 2 - 10, Palette.INK);
            case FORM -> drawForm(g);
            case TRUST -> drawTrust(g);
            case MAIN -> drawMain(g);
        }
        if (!message.isEmpty()) {
            int y = mode == Mode.MAIN ? height - 40 : height - 14;
            String m = font.plainSubstrByWidth(message, width - 2 * PAD - 12);
            g.text(font, Component.literal(m), PAD + 8, y, messageBad ? Palette.BAD : Palette.DIM, false);
        }
        super.extractRenderState(g, mouseX, mouseY, partialTick);
    }

    private void centred(GuiGraphicsExtractor g, String s, int y, int colour) {
        g.text(font, Component.literal(s), (width - font.width(s)) / 2, y, colour, false);
    }

    private void card(GuiGraphicsExtractor g, int x1, int y1, int x2, int y2) {
        g.fill(x1, y1, x2, y2, Palette.PANEL);
        g.fill(x1, y1, x2, y1 + 3, Palette.ROSE);
    }

    private void drawForm(GuiGraphicsExtractor g) {
        int x = formLeft(), w = Math.min(280, width - 2 * PAD), y = Math.max(54, height / 2 - 80);
        card(g, x - 10, y - 30, x + w + 10, y + 148);
        g.text(font, Component.literal("SERVER TERMINAL - LOG IN TO YOUR PANEL"), x, y - 20, Palette.ROSE, false);
        g.text(font, Component.literal("Panel address"), x, y + 2, Palette.DIM, false);
        g.text(font, Component.literal("Username"), x, y + 40, Palette.DIM, false);
        g.text(font, Component.literal("Password (not saved)"), x, y + 78, Palette.DIM, false);
    }

    private void drawTrust(GuiGraphicsExtractor g) {
        int x = formLeft(), w = Math.min(280, width - 2 * PAD), y = height / 2 - 70;
        card(g, x - 10, y - 12, x + w + 10, y + 128);
        g.text(font, Component.literal(pendingChanged ? "THE PANEL'S CERTIFICATE CHANGED" : "CHECK THE PANEL'S CERTIFICATE"), x, y, pendingChanged ? Palette.BAD : Palette.ROSE, false);
        List<String> text = new ArrayList<>();
        text.add(pendingChanged
            ? "This can happen when the panel PC's address changed. If you didn't expect it, someone may be listening in: choose Back."
            : "First connection to this panel. Compare this with the SHA-256 line the panel printed when it started:");
        int ty = y + 14;
        for (String t : text) {
            for (var part : font.split(Component.literal(t), w)) {
                g.text(font, part, x, ty, Palette.INK, false);
                ty += 10;
            }
        }
        ty += 4;
        String fp = pendingFingerprint;
        int half = fp.length() / 2;
        int cut = fp.lastIndexOf(':', half) + 1;
        g.text(font, Component.literal(fp.substring(0, cut)), x, ty, Palette.ROSE, false);
        g.text(font, Component.literal(fp.substring(cut)), x, ty + 10, Palette.ROSE, false);
    }

    private void drawMain(GuiGraphicsExtractor g) {
        PanelClient.Status s = status;
        int right = width - PAD - sideWidth();
        // status line
        String st = s.state.toUpperCase(Locale.ROOT);
        int bw = font.width(st) + 8;
        int sx = width - PAD - 60 - 8 - bw;
        g.fill(sx, 23, sx + bw, 39, Palette.forState(s.state));
        g.text(font, Component.literal(st), sx + 4, 27, 0xFF160C12, false);
        // console
        int top = consoleTop(), bottom = consoleBottom();
        g.fill(PAD + 6, top, right, bottom, Palette.CONSOLE);
        g.fill(PAD + 6, top, PAD + 8, bottom, Palette.ROSE);
        int vis = visibleLines();
        int maxW = right - PAD - 6 - 10;
        PanelClient.Line[] arr = lines.toArray(new PanelClient.Line[0]);
        int end = arr.length - scroll;
        int start = Math.max(0, end - vis);
        int y = bottom - 4 - (end - start) * 10;
        for (int i = start; i < end; i++) {
            PanelClient.Line l = arr[i];
            String text = font.plainSubstrByWidth(TextSafety.clean(l.text(), 400), maxW);
            g.text(font, Component.literal(text), PAD + 12, y, colourFor(l), false);
            y += 10;
        }
        if (arr.length == 0) g.text(font, Component.literal("Waiting for the console..."), PAD + 12, top + 6, Palette.DIM, false);
        if (scroll > 0) {
            String more = "↓ " + scroll + " newer lines (scroll down)";
            g.fill(right - font.width(more) - 8, bottom - 13, right, bottom, 0xEE331A26);
            g.text(font, Component.literal(more), right - font.width(more) - 4, bottom - 11, Palette.ROSE, false);
        }
        // side: players and performance
        if (sideWidth() > 0) {
            int x = right + 6, x2 = width - PAD;
            card(g, x, top, x2, bottom);
            int ty = top + 8;
            g.text(font, Component.literal("PLAYERS " + s.players.size() + (s.maxPlayers > 0 ? "/" + s.maxPlayers : "")), x + 6, ty, Palette.ROSE, false);
            ty += 14;
            int maxPlayersShown = Math.max(1, (bottom - top - 90) / 10);
            for (int i = 0; i < s.players.size() && i < maxPlayersShown; i++) {
                g.text(font, Component.literal(font.plainSubstrByWidth(TextSafety.clean(s.players.get(i), 48), x2 - x - 12)), x + 6, ty, Palette.INK, false);
                ty += 10;
            }
            if (s.players.size() > maxPlayersShown) {
                g.text(font, Component.literal("+" + (s.players.size() - maxPlayersShown) + " more"), x + 6, ty, Palette.DIM, false);
            }
            if (s.players.isEmpty()) g.text(font, Component.literal("Nobody online"), x + 6, ty, Palette.DIM, false);
            int py = bottom - 60;
            g.text(font, Component.literal("PERFORMANCE"), x + 6, py, Palette.ROSE, false);
            g.text(font, Component.literal(s.tps >= 0 ? "TPS " + fmt(s.tps) : "TPS -"), x + 6, py + 14, s.tps >= 19 ? Palette.OK : s.tps >= 15 ? Palette.WARN : s.tps >= 0 ? Palette.BAD : Palette.DIM, false);
            g.text(font, Component.literal(s.mspt >= 0 ? "MSPT " + fmt(s.mspt) : "MSPT -"), x + 6, py + 24, s.mspt < 0 ? Palette.DIM : s.mspt <= 50 ? Palette.OK : Palette.BAD, false);
            g.text(font, Component.literal(s.memoryBytes > 0 ? "RAM " + (s.memoryBytes / (1024 * 1024)) + " MB" : "RAM -"), x + 6, py + 34, Palette.DIM, false);
            g.text(font, Component.literal("Up " + uptime(s.uptime)), x + 6, py + 44, Palette.DIM, false);
        }
    }

    private static int colourFor(PanelClient.Line l) {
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

    private static String uptime(long s) {
        if (s <= 0) return "-";
        if (s < 3600) return (s / 60) + "m";
        return (s / 3600) + "h " + ((s % 3600) / 60) + "m";
    }
}
