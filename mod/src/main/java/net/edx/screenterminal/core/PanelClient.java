package net.edx.screenterminal.core;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509ExtendedTrustManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.security.cert.CertificateEncodingException;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Talks to an E_DX SCREEN TERMINAL PLUS panel over its JSON API.
 *
 * <p>The panel normally uses a self-made certificate, so instead of the usual certificate
 * authorities this client trusts exactly one certificate: the one whose SHA-256 fingerprint the
 * player confirmed against the fingerprint the panel prints when it starts ("trust on first use").
 * A different certificate is refused until the player confirms the new fingerprint.
 *
 * <p>Logging in gives a session cookie. Only that session token is saved, never the password.
 * Blocking calls: run them off the game's render thread. Plain Java 8, so the same code runs on
 * every Minecraft version the mod supports.
 */
public final class PanelClient {
    private static final int TIMEOUT_MS = 10000;
    private static final int MAX_BODY = 4 * 1024 * 1024;

    private final URI base;
    private final String pinnedFingerprint;
    private final AtomicReference<String> seenFingerprint = new AtomicReference<String>();
    private final SSLSocketFactory sslFactory;
    private volatile String token;
    private volatile String csrf;

    /** The panel's certificate isn't the one the player trusted (or none was trusted yet). */
    public static final class UntrustedCertificateException extends IOException {
        private static final long serialVersionUID = 1L;
        public final String fingerprint;
        public final boolean changed;

        UntrustedCertificateException(String fingerprint, boolean changed) {
            super(changed ? "The panel's certificate changed." : "New panel certificate.");
            this.fingerprint = fingerprint;
            this.changed = changed;
        }
    }

    /** The panel answered with an error (wrong password, not allowed, logged out...). */
    public static final class PanelException extends IOException {
        private static final long serialVersionUID = 1L;
        public final int status;

        PanelException(int status, String message) {
            super(message);
            this.status = status;
        }

        public boolean loggedOut() {
            return status == 401;
        }
    }

    /**
     * @param address           what the player typed: "https://host:25580", "host:25580" or "host"
     * @param pinnedFingerprint the trusted certificate (AB:CD:... form), or null for none yet
     * @param token             a saved session token, or null
     */
    public PanelClient(String address, String pinnedFingerprint, String token) throws IOException {
        this.base = normalise(address);
        this.pinnedFingerprint = blank(pinnedFingerprint) ? null : pinnedFingerprint.trim().toUpperCase(Locale.ROOT);
        this.token = blank(token) ? null : token;
        this.sslFactory = secure() ? pinnedContext().getSocketFactory() : null;
    }

    static boolean blank(String s) {
        return s == null || s.trim().isEmpty();
    }

    /** Turns what the player typed into the panel's base address, or explains what's wrong. */
    public static URI normalise(String address) throws IOException {
        String a = address == null ? "" : address.trim();
        if (a.isEmpty()) throw new IOException("Type the panel's address, e.g. 192.168.1.20:25580");
        if (!a.contains("://")) a = "https://" + a;
        try {
            URI u = new URI(a);
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            if (!scheme.equals("https") && !scheme.equals("http")) throw new IOException("The address must start with https:// or http://");
            if (u.getHost() == null || u.getHost().isEmpty()) throw new IOException("That address has no host name.");
            if (u.getUserInfo() != null) throw new IOException("Don't put a name or password in the address.");
            int port = u.getPort() > 0 ? u.getPort() : 25580;
            return new URI(scheme, null, u.getHost(), port, "/", null, null);
        } catch (URISyntaxException e) {
            throw new IOException("That doesn't look like an address.");
        }
    }

    public URI base() {
        return base;
    }

    public boolean secure() {
        return "https".equals(base.getScheme());
    }

    public String token() {
        return token;
    }

    public boolean loggedIn() {
        return token != null && csrf != null;
    }

    /** SHA-256 of a DER certificate as AB:CD:... (the same form the panel prints). */
    public static String fingerprint(byte[] der) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(der);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < d.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.ROOT, "%02X", d[i] & 0xff));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private SSLContext pinnedContext() throws IOException {
        X509ExtendedTrustManager tm = new X509ExtendedTrustManager() {
            private void check(X509Certificate[] chain) throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException("No certificate.");
                String fp;
                try {
                    fp = fingerprint(chain[0].getEncoded());
                } catch (CertificateEncodingException e) {
                    throw new CertificateException(e);
                }
                seenFingerprint.set(fp);
                if (pinnedFingerprint == null || !pinnedFingerprint.equals(fp)) throw new CertificateException("Certificate not trusted yet.");
                chain[0].checkValidity();
            }

            // The pin replaces host-name checks: the panel is often reached by an IP address that
            // isn't in its certificate, and only the exact trusted certificate is accepted anyway.
            @Override public void checkServerTrusted(X509Certificate[] chain, String authType, Socket s) throws CertificateException { check(chain); }
            @Override public void checkServerTrusted(X509Certificate[] chain, String authType, SSLEngine e) throws CertificateException { check(chain); }
            @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException { check(chain); }
            @Override public void checkClientTrusted(X509Certificate[] chain, String authType, Socket s) throws CertificateException { throw new CertificateException("Not a server."); }
            @Override public void checkClientTrusted(X509Certificate[] chain, String authType, SSLEngine e) throws CertificateException { throw new CertificateException("Not a server."); }
            @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException { throw new CertificateException("Not a server."); }
            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
        try {
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(null, new TrustManager[] { tm }, new SecureRandom());
            return ctx;
        } catch (Exception e) {
            throw new IOException("Couldn't set up a secure connection: " + e.getMessage(), e);
        }
    }

    // ------------------------------------------------------------------ requests

    private static byte[] readAll(InputStream in) throws IOException {
        if (in == null) return new byte[0];
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_BODY) throw new IOException("The panel's answer was too big.");
            }
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private JsonObject call(String method, String path, JsonObject body) throws IOException {
        URL url = base.resolve(path).toURL();
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        if (c instanceof HttpsURLConnection) {
            HttpsURLConnection https = (HttpsURLConnection) c;
            https.setSSLSocketFactory(sslFactory);
            // Java hands the host-name check to the trust manager above (it is an
            // X509ExtendedTrustManager), and that accepts only the pinned certificate, so a panel
            // reached by an address that isn't in its certificate still works (tested in
            // PanelIntegrationTest with EDX_PANEL_ALIAS_URL).
            https.setHostnameVerifier(HttpsURLConnection.getDefaultHostnameVerifier());
        }
        c.setConnectTimeout(TIMEOUT_MS);
        c.setReadTimeout(TIMEOUT_MS);
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setRequestMethod(method);
        c.setRequestProperty("Accept", "application/json");
        c.setRequestProperty("User-Agent", "EDX-Screen-Terminal-Mod");
        if (token != null) c.setRequestProperty("Cookie", "edxsid=" + token);
        int status;
        byte[] raw;
        try {
            if (!method.equals("GET")) {
                if (csrf != null) c.setRequestProperty("X-CSRF-Token", csrf);
                byte[] data = (body == null ? "{}" : body.toString()).getBytes(StandardCharsets.UTF_8);
                c.setRequestProperty("Content-Type", "application/json");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(data.length);
                OutputStream out = c.getOutputStream();
                try {
                    out.write(data);
                } finally {
                    out.close();
                }
            }
            status = c.getResponseCode();
            raw = readAll(status >= 400 ? c.getErrorStream() : c.getInputStream());
        } catch (SSLException e) {
            String fp = seenFingerprint.get();
            if (fp != null && !fp.equals(pinnedFingerprint)) throw new UntrustedCertificateException(fp, pinnedFingerprint != null);
            throw new IOException("Secure connection failed. If the panel runs without https, use http:// in the address.");
        } catch (ConnectException | UnknownHostException e) {
            throw new IOException("Couldn't reach the panel at " + base.getHost() + ":" + base.getPort() + ". Is it running, and is the port open?");
        } catch (SocketTimeoutException e) {
            throw new IOException("The panel didn't answer in time.");
        } catch (IOException e) {
            String fp = seenFingerprint.get();
            if (secure() && fp != null && !fp.equals(pinnedFingerprint)) throw new UntrustedCertificateException(fp, pinnedFingerprint != null);
            if (e instanceof PanelException) throw e;
            throw new IOException("Connection problem: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        } finally {
            c.disconnect();
        }
        for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) {
            if (h.getKey() == null || !h.getKey().equalsIgnoreCase("set-cookie")) continue;
            for (String v : h.getValue()) {
                if (v.startsWith("edxsid=")) {
                    int semi = v.indexOf(';');
                    String t = v.substring(7, semi < 0 ? v.length() : semi);
                    token = t.isEmpty() ? null : t;
                }
            }
        }
        JsonObject json;
        try {
            JsonElement el = new JsonParser().parse(new String(raw, StandardCharsets.UTF_8));
            json = el != null && el.isJsonObject() ? el.getAsJsonObject() : new JsonObject();
        } catch (RuntimeException e) {
            json = new JsonObject();
        }
        if (status >= 400) {
            if (status == 401) { token = null; csrf = null; }
            String msg = json.has("error") ? json.get("error").getAsString() : "The panel said no (" + status + ").";
            throw new PanelException(status, msg);
        }
        return json;
    }

    /** Checks the panel is there and is an E_DX panel. Returns its title. */
    public String hello() throws IOException {
        JsonObject st = call("GET", "/api/state", null);
        if (!st.has("product")) throw new IOException("That address answered, but it isn't an E_DX SCREEN TERMINAL PLUS panel.");
        if (st.has("needsSetup") && st.get("needsSetup").getAsBoolean()) throw new IOException("Finish the panel's first-run setup in a web browser first.");
        if (st.has("loggedIn") && st.get("loggedIn").getAsBoolean() && st.has("me") && st.get("me").isJsonObject()) {
            csrf = str(st.getAsJsonObject("me"), "csrf");
        }
        return str(st, "title");
    }

    public Me login(String username, String password) throws IOException {
        JsonObject b = new JsonObject();
        b.addProperty("username", username);
        b.addProperty("password", password);
        token = null;
        csrf = null;
        JsonObject r = call("POST", "/api/login", b);
        if (token == null) throw new IOException("The panel didn't start a session.");
        return me(r.getAsJsonObject("me"));
    }

    /** Re-opens a saved session. Throws PanelException(401) if it has expired. */
    public Me resume() throws IOException {
        if (token == null) throw new PanelException(401, "Please log in.");
        return me(call("GET", "/api/me", null));
    }

    private Me me(JsonObject m) throws IOException {
        if (m == null || !m.has("user")) throw new IOException("Unexpected answer from the panel.");
        csrf = str(m, "csrf");
        JsonObject u = m.getAsJsonObject("user");
        List<String> perms = new ArrayList<String>();
        if (u.has("permissions") && u.get("permissions").isJsonArray()) {
            for (JsonElement e : u.getAsJsonArray("permissions")) perms.add(e.getAsString());
        }
        return new Me(str(u, "name"), str(u, "roleLabel"), perms);
    }

    public void logout() {
        try {
            if (loggedIn()) call("POST", "/api/logout", null);
        } catch (IOException ignored) {
            // logging out of a panel that's gone is fine
        }
        token = null;
        csrf = null;
    }

    public Status status() throws IOException {
        JsonObject r = call("GET", "/api/status", null);
        JsonObject s = r.getAsJsonObject("server");
        Status st = new Status();
        st.state = str(s, "state");
        st.version = str(s, "version");
        st.uptime = s.has("uptime") && !s.get("uptime").isJsonNull() ? s.get("uptime").getAsLong() : 0;
        st.maxPlayers = s.has("maxPlayers") && !s.get("maxPlayers").isJsonNull() ? s.get("maxPlayers").getAsInt() : 0;
        if (s.has("players") && s.get("players").isJsonArray()) {
            for (JsonElement p : s.getAsJsonArray("players")) {
                if (p.isJsonObject()) st.players.add(str(p.getAsJsonObject(), "name"));
            }
        }
        if (s.has("perf") && s.get("perf").isJsonObject()) {
            JsonObject perf = s.getAsJsonObject("perf");
            st.tps = firstNumber(perf, "tps");
            st.mspt = firstNumber(perf, "mspt");
        }
        if (s.has("stats") && s.get("stats").isJsonObject()) {
            JsonObject stats = s.getAsJsonObject("stats");
            st.memoryBytes = stats.has("memoryBytes") && !stats.get("memoryBytes").isJsonNull() ? stats.get("memoryBytes").getAsLong() : -1;
            st.cpu = stats.has("cpuPercent") && !stats.get("cpuPercent").isJsonNull() ? stats.get("cpuPercent").getAsDouble() : -1;
        }
        return st;
    }

    /** Console lines after line number {@code after} (0 for the recent history). */
    public List<Line> console(long after) throws IOException {
        JsonObject r = call("GET", "/api/console?after=" + after, null);
        List<Line> out = new ArrayList<Line>();
        if (r.has("lines") && r.get("lines").isJsonArray()) {
            JsonArray arr = r.getAsJsonArray("lines");
            int start = Math.max(0, arr.size() - 500);
            for (int i = start; i < arr.size(); i++) {
                JsonObject l = arr.get(i).getAsJsonObject();
                out.add(new Line(l.get("n").getAsLong(), str(l, "kind"), str(l, "text")));
            }
        }
        return out;
    }

    public void send(String command) throws IOException {
        JsonObject b = new JsonObject();
        b.addProperty("command", command);
        call("POST", "/api/console", b);
    }

    /** start, stop, restart or kill. */
    public void power(String action) throws IOException {
        JsonObject b = new JsonObject();
        b.addProperty("action", action);
        call("POST", "/api/power", b);
    }

    /** Asks the server for TPS (and MSPT on Paper); the numbers arrive with the next status. */
    public void measure() throws IOException {
        call("POST", "/api/perf", null);
    }

    // ------------------------------------------------------------------ data

    private static String str(JsonObject o, String key) {
        return o != null && o.has(key) && !o.get(key).isJsonNull() ? o.get(key).getAsString() : "";
    }

    private static double firstNumber(JsonObject o, String key) {
        if (!o.has(key) || !o.get(key).isJsonArray()) return -1;
        JsonArray a = o.getAsJsonArray(key);
        if (a.size() == 0 || a.get(0).isJsonNull()) return -1;
        try {
            return a.get(0).getAsDouble();
        } catch (RuntimeException e) {
            return -1;
        }
    }

    public static final class Me {
        private final String name;
        private final String role;
        private final List<String> permissions;

        public Me(String name, String role, List<String> permissions) {
            this.name = name;
            this.role = role;
            this.permissions = Collections.unmodifiableList(new ArrayList<String>(permissions));
        }

        public String name() { return name; }
        public String role() { return role; }
        public List<String> permissions() { return permissions; }
        public boolean can(String perm) { return permissions.contains(perm); }
    }

    public static final class Line {
        private final long n;
        private final String kind;
        private final String text;

        public Line(long n, String kind, String text) {
            this.n = n;
            this.kind = kind;
            this.text = text;
        }

        public long n() { return n; }
        public String kind() { return kind; }
        public String text() { return text; }
    }

    public static final class Status {
        public String state = "stopped";
        public String version = "";
        public long uptime;
        public int maxPlayers;
        public final List<String> players = new ArrayList<String>();
        public double tps = -1;
        public double mspt = -1;
        public long memoryBytes = -1;
        public double cpu = -1;
    }
}
