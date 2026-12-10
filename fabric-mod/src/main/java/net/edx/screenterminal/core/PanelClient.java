package net.edx.screenterminal.core;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLException;
import javax.net.ssl.X509ExtendedTrustManager;
import java.io.IOException;
import java.net.ConnectException;
import java.net.Socket;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.security.cert.CertificateEncodingException;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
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
 * Blocking calls: run them off the game's render thread.
 */
public final class PanelClient {
    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    private static final int MAX_BODY = 4 * 1024 * 1024;

    private final URI base;
    private final String pinnedFingerprint;
    private final AtomicReference<String> seenFingerprint = new AtomicReference<>();
    private final HttpClient http;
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
        this.pinnedFingerprint = pinnedFingerprint == null || pinnedFingerprint.isBlank() ? null : pinnedFingerprint.trim().toUpperCase(Locale.ROOT);
        this.token = token == null || token.isBlank() ? null : token;
        HttpClient.Builder builder = HttpClient.newBuilder().connectTimeout(TIMEOUT).followRedirects(HttpClient.Redirect.NEVER);
        if ("https".equals(base.getScheme())) builder.sslContext(pinnedContext());
        this.http = builder.build();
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
            ctx.init(null, new javax.net.ssl.TrustManager[] { tm }, new SecureRandom());
            return ctx;
        } catch (Exception e) {
            throw new IOException("Couldn't set up a secure connection: " + e.getMessage(), e);
        }
    }

    // ------------------------------------------------------------------ requests

    private JsonObject call(String method, String path, JsonObject body) throws IOException {
        HttpRequest.Builder req = HttpRequest.newBuilder(base.resolve(path)).timeout(TIMEOUT)
            .header("Accept", "application/json")
            .header("User-Agent", "EDX-Screen-Terminal-Fabric");
        if (token != null) req.header("Cookie", "edxsid=" + token);
        if (!method.equals("GET")) {
            if (csrf != null) req.header("X-CSRF-Token", csrf);
            req.header("Content-Type", "application/json");
            req.method(method, HttpRequest.BodyPublishers.ofString(body == null ? "{}" : body.toString(), StandardCharsets.UTF_8));
        } else {
            req.GET();
        }
        HttpResponse<byte[]> res;
        try {
            res = http.send(req.build(), HttpResponse.BodyHandlers.ofByteArray());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Cancelled.");
        } catch (SSLException e) {
            String fp = seenFingerprint.get();
            if (fp != null && !fp.equals(pinnedFingerprint)) throw new UntrustedCertificateException(fp, pinnedFingerprint != null);
            throw new IOException("Secure connection failed. If the panel runs without https, use http:// in the address.");
        } catch (HttpConnectTimeoutException | ConnectException e) {
            throw new IOException("Couldn't reach the panel at " + base.getHost() + ":" + base.getPort() + ". Is it running, and is the port open?");
        } catch (HttpTimeoutException e) {
            throw new IOException("The panel didn't answer in time.");
        } catch (IOException e) {
            String fp = seenFingerprint.get();
            if (secure() && fp != null && !fp.equals(pinnedFingerprint)) throw new UntrustedCertificateException(fp, pinnedFingerprint != null);
            throw new IOException("Connection problem: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
        Optional<String> cookie = res.headers().allValues("set-cookie").stream().filter(c -> c.startsWith("edxsid=")).findFirst();
        cookie.ifPresent(c -> {
            String v = c.substring(7, c.indexOf(';') < 0 ? c.length() : c.indexOf(';'));
            token = v.isEmpty() ? null : v;
        });
        byte[] raw = res.body();
        if (raw.length > MAX_BODY) throw new IOException("The panel's answer was too big.");
        JsonObject json;
        try {
            JsonElement el = JsonParser.parseString(new String(raw, StandardCharsets.UTF_8));
            json = el.isJsonObject() ? el.getAsJsonObject() : new JsonObject();
        } catch (RuntimeException e) {
            json = new JsonObject();
        }
        if (res.statusCode() >= 400) {
            if (res.statusCode() == 401) { token = null; csrf = null; }
            String msg = json.has("error") ? json.get("error").getAsString() : "The panel said no (" + res.statusCode() + ").";
            throw new PanelException(res.statusCode(), msg);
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
        List<String> perms = new ArrayList<>();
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
        List<Line> out = new ArrayList<>();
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
        if (a.isEmpty() || a.get(0).isJsonNull()) return -1;
        try {
            return a.get(0).getAsDouble();
        } catch (RuntimeException e) {
            return -1;
        }
    }

    public record Me(String name, String role, List<String> permissions) {
        public boolean can(String perm) {
            return permissions.contains(perm);
        }
    }

    public record Line(long n, String kind, String text) {
    }

    public static final class Status {
        public String state = "stopped";
        public String version = "";
        public long uptime;
        public int maxPlayers;
        public final List<String> players = new ArrayList<>();
        public double tps = -1;
        public double mspt = -1;
        public long memoryBytes = -1;
        public double cpu = -1;
    }
}
