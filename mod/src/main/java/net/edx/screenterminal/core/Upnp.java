package net.edx.screenterminal.core;

import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Asks the home router to forward a port (UPnP IGD), the same way the panel's Remote Access page
 * does. The public IP comes from the router itself, so no outside "what's my IP" service is used.
 * Blocking: call it off the game's render thread. Plain Java 8.
 */
public final class Upnp {
    private static final String SSDP_ADDR = "239.255.255.250";
    private static final String[] SERVICES = {
        "urn:schemas-upnp-org:service:WANIPConnection:2",
        "urn:schemas-upnp-org:service:WANIPConnection:1",
        "urn:schemas-upnp-org:service:WANPPPConnection:1",
    };
    private static final int MAX_BODY = 1024 * 1024;

    public static final class Gateway {
        private final String control, service, name, localAddress;

        public Gateway(String control, String service, String name, String localAddress) {
            this.control = control;
            this.service = service;
            this.name = name;
            this.localAddress = localAddress;
        }

        public String control() { return control; }
        public String service() { return service; }
        public String name() { return name; }
        public String localAddress() { return localAddress; }
    }

    private Gateway gateway;
    private final List<int[]> mapped = new ArrayList<int[]>(); // {port, 0=TCP 1=UDP}

    public synchronized Gateway findGateway() throws IOException {
        if (gateway != null) return gateway;
        for (String location : discover(3000)) {
            try {
                URI loc = URI.create(location);
                if (!"http".equals(loc.getScheme())) continue;
                String desc = httpText(loc.toURL(), null, null).body;
                for (String svc : SERVICES) {
                    Matcher m = Pattern.compile("<serviceType>" + Pattern.quote(svc) + "</serviceType>[\\s\\S]*?<controlURL>([^<]+)</controlURL>").matcher(desc);
                    if (m.find()) {
                        Matcher nm = Pattern.compile("<friendlyName>([^<]*)</friendlyName>").matcher(desc);
                        URI control = loc.resolve(m.group(1).trim());
                        if (!"http".equals(control.getScheme())) continue;
                        gateway = new Gateway(control.toString(), svc, nm.find() ? unescape(nm.group(1)) : "Router", localAddressFor(control));
                        return gateway;
                    }
                }
            } catch (IOException | IllegalArgumentException ignored) {
                // try the next answer
            }
        }
        throw new IOException("No UPnP router found. Turn on UPnP in your router's settings, or forward the port by hand.");
    }

    /** Finds routers with SSDP (UDP multicast). Returns their description addresses. */
    static List<String> discover(int timeoutMs) throws IOException {
        List<String> found = new ArrayList<String>();
        try (DatagramSocket sock = new DatagramSocket()) {
            sock.setSoTimeout(250);
            InetAddress group = InetAddress.getByName(SSDP_ADDR);
            for (String st : new String[] { "urn:schemas-upnp-org:device:InternetGatewayDevice:1", "urn:schemas-upnp-org:service:WANIPConnection:1" }) {
                byte[] msg = ("M-SEARCH * HTTP/1.1\r\nHOST: " + SSDP_ADDR + ":1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: " + st + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
                sock.send(new DatagramPacket(msg, msg.length, group, 1900));
            }
            long end = System.currentTimeMillis() + timeoutMs;
            byte[] buf = new byte[4096];
            while (System.currentTimeMillis() < end) {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                try {
                    sock.receive(p);
                } catch (SocketTimeoutException e) {
                    if (!found.isEmpty() && System.currentTimeMillis() > end - timeoutMs / 2) break;
                    continue;
                }
                Matcher m = Pattern.compile("(?im)^location:\\s*(\\S+)").matcher(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                if (m.find() && !found.contains(m.group(1))) found.add(m.group(1));
            }
        }
        return found;
    }

    /** The address of this PC on the network that leads to the router. */
    private static String localAddressFor(URI control) throws IOException {
        int port = control.getPort() > 0 ? control.getPort() : 80;
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(control.getHost(), port), 3000);
            InetAddress a = s.getLocalAddress();
            if (!(a instanceof Inet4Address)) throw new IOException("The router is only reachable over IPv6.");
            return a.getHostAddress();
        }
    }

    private static final class Reply {
        final int status;
        final String body;

        Reply(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    private static Reply httpText(URL url, String soapAction, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) url.openConnection(java.net.Proxy.NO_PROXY);
        c.setConnectTimeout(5000);
        c.setReadTimeout(5000);
        c.setInstanceFollowRedirects(false);
        if (body != null) {
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
            c.setRequestProperty("SOAPAction", "\"" + soapAction + "\"");
            c.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
        }
        int status = c.getResponseCode();
        try (InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream()) {
            byte[] data = in == null ? new byte[0] : readUpTo(in, MAX_BODY);
            return new Reply(status, new String(data, StandardCharsets.UTF_8));
        } finally {
            c.disconnect();
        }
    }

    private static byte[] readUpTo(InputStream in, int max) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while (out.size() < max && (n = in.read(buf, 0, Math.min(buf.length, max - out.size()))) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    static String xmlEscape(String s) {
        StringBuilder sb = new StringBuilder();
        for (char ch : s.toCharArray()) {
            if (ch == '<') sb.append("&lt;");
            else if (ch == '>') sb.append("&gt;");
            else if (ch == '&') sb.append("&amp;");
            else if (ch == '\'') sb.append("&apos;");
            else if (ch == '"') sb.append("&quot;");
            else sb.append(ch);
        }
        return sb.toString();
    }

    private static String unescape(String s) {
        return s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&");
    }

    public static String envelope(String service, String action, Map<String, String> args) {
        StringBuilder sb = new StringBuilder("<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" "
            + "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:" + action + " xmlns:u=\"" + service + "\">");
        for (Map.Entry<String, String> e : args.entrySet()) sb.append('<').append(e.getKey()).append('>').append(xmlEscape(e.getValue())).append("</").append(e.getKey()).append('>');
        return sb.append("</u:").append(action).append("></s:Body></s:Envelope>").toString();
    }

    private String soap(String action, Map<String, String> args) throws IOException {
        Gateway gw = findGateway();
        Reply r = httpText(URI.create(gw.control()).toURL(), gw.service() + "#" + action, envelope(gw.service(), action, args));
        if (r.status != 200) {
            Matcher code = Pattern.compile("<errorCode>(\\d+)</errorCode>").matcher(r.body);
            Matcher desc = Pattern.compile("<errorDescription>([^<]*)</errorDescription>").matcher(r.body);
            String c = code.find() ? code.group(1) : String.valueOf(r.status);
            String d = desc.find() ? ": " + unescape(desc.group(1)) : "";
            if ("718".equals(c)) throw new IOException("Another device already uses that port on the router. Pick a different port.");
            throw new IOException("The router refused (" + c + d + ").");
        }
        return r.body;
    }

    /** The public IP the router reports, or null if it won't say. */
    public String publicIp() throws IOException {
        Matcher m = Pattern.compile("<NewExternalIPAddress>([^<]*)</NewExternalIPAddress>").matcher(soap("GetExternalIPAddress", new LinkedHashMap<String, String>()));
        String ip = m.find() ? m.group(1).trim() : "";
        return ip.isEmpty() ? null : ip;
    }

    /** Forwards {@code port} on the router to this PC (TCP, or UDP for voice chat mods). */
    public synchronized void map(int port, boolean udp, String label) throws IOException {
        Gateway gw = findGateway();
        Map<String, String> a = new LinkedHashMap<String, String>();
        a.put("NewRemoteHost", "");
        a.put("NewExternalPort", String.valueOf(port));
        a.put("NewProtocol", udp ? "UDP" : "TCP");
        a.put("NewInternalPort", String.valueOf(port));
        a.put("NewInternalClient", gw.localAddress());
        a.put("NewEnabled", "1");
        a.put("NewPortMappingDescription", "EDX Screen Terminal: " + label);
        a.put("NewLeaseDuration", "0");
        soap("AddPortMapping", a);
        for (int[] m : mapped) if (m[0] == port && m[1] == (udp ? 1 : 0)) return;
        mapped.add(new int[] { port, udp ? 1 : 0 });
    }

    public synchronized boolean hasMappings() {
        return !mapped.isEmpty();
    }

    /** Removes every forward this made. Never throws. */
    public synchronized void unmapAll() {
        List<int[]> list = new ArrayList<int[]>(mapped);
        mapped.clear();
        for (int[] m : list) {
            Map<String, String> a = new LinkedHashMap<String, String>();
            a.put("NewRemoteHost", "");
            a.put("NewExternalPort", String.valueOf(m[0]));
            a.put("NewProtocol", m[1] == 1 ? "UDP" : "TCP");
            try {
                soap("DeletePortMapping", a);
            } catch (IOException ignored) {
                // the router may already have dropped it
            }
        }
    }
}
