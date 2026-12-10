import java.io.FilterReader;
import java.io.IOException;
import java.io.Reader;
import java.io.StringReader;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;

/**
 * Turns one source tree into the right code for each Minecraft version and loader.
 *
 * <pre>
 * //#if MC >= 1.20.2 && FABRIC
 * ...code for Fabric on 1.20.2 and newer...
 * //#elif MC >= 1.16
 * ...
 * //#else
 * ...
 * //#endif
 * </pre>
 *
 * Conditions: MC compared with a version (==, !=, &lt;, &lt;=, &gt;, &gt;=), JAVA compared with a
 * number, the loader flags FABRIC, NEOFORGE and QUILT (Quilt builds are also FABRIC),
 * and !, &amp;&amp;, || and parentheses. Blocks nest. Lines in inactive blocks are dropped and
 * replaced by empty lines, so line numbers in errors match the shared source.
 */
public final class EdxPreprocessor {
    private EdxPreprocessor() {
    }

    public static final class Vars {
        final String mc;
        final int java;
        final String loader;

        public Vars(String mc, int java, String loader) {
            this.mc = mc;
            this.java = java;
            this.loader = loader;
        }
    }

    /** Compares versions like 1.14.4, 1.21.11, 26.1.2: 1 if a is newer, -1 if older, 0 if equal. */
    public static int compare(String a, String b) {
        String[] x = a.split("\\.");
        String[] y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? Integer.parseInt(x[i]) : 0;
            int q = i < y.length ? Integer.parseInt(y[i]) : 0;
            if (p != q) return p > q ? 1 : -1;
        }
        return 0;
    }

    public static String process(String text, Vars v, String fileName) {
        String[] lines = text.split("\n", -1);
        StringBuilder out = new StringBuilder();
        // Each frame: [parentActive, thisBranchActive, anyBranchTaken, sawElse]
        Deque<boolean[]> stack = new ArrayDeque<boolean[]>();
        boolean active = true;
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            String t = line.trim();
            String where = fileName + ":" + (i + 1);
            if (t.startsWith("//#if ")) {
                boolean cond = active && eval(t.substring(6), v, where);
                stack.push(new boolean[] { active, cond, cond, false });
                active = cond;
                line = "";
            } else if (t.startsWith("//#elif ")) {
                if (stack.isEmpty()) throw new IllegalStateException(where + ": //#elif without //#if");
                boolean[] f = stack.peek();
                if (f[3]) throw new IllegalStateException(where + ": //#elif after //#else");
                boolean cond = f[0] && !f[2] && eval(t.substring(8), v, where);
                f[1] = cond;
                f[2] = f[2] || cond;
                active = cond;
                line = "";
            } else if (t.equals("//#else")) {
                if (stack.isEmpty()) throw new IllegalStateException(where + ": //#else without //#if");
                boolean[] f = stack.peek();
                if (f[3]) throw new IllegalStateException(where + ": two //#else");
                f[3] = true;
                boolean cond = f[0] && !f[2];
                f[1] = cond;
                f[2] = true;
                active = cond;
                line = "";
            } else if (t.equals("//#endif")) {
                if (stack.isEmpty()) throw new IllegalStateException(where + ": //#endif without //#if");
                active = stack.pop()[0];
                line = "";
            } else if (t.startsWith("//#")) {
                throw new IllegalStateException(where + ": unknown directive " + t);
            } else if (!active) {
                line = "";
            }
            out.append(line);
            if (i < lines.length - 1) out.append('\n');
        }
        if (!stack.isEmpty()) throw new IllegalStateException(fileName + ": missing //#endif");
        return out.toString();
    }

    // ---- a small expression parser
    private static boolean eval(String expr, Vars v, String where) {
        List<String> tokens = tokenize(expr, where);
        int[] pos = { 0 };
        boolean r = or(tokens, pos, v, where);
        if (pos[0] != tokens.size()) throw new IllegalStateException(where + ": can't read condition '" + expr + "'");
        return r;
    }

    private static List<String> tokenize(String s, String where) {
        List<String> out = new ArrayList<>();
        int i = 0;
        while (i < s.length()) {
            char c = s.charAt(i);
            if (Character.isWhitespace(c)) { i++; continue; }
            if (s.startsWith("&&", i) || s.startsWith("||", i) || s.startsWith(">=", i) || s.startsWith("<=", i) || s.startsWith("==", i) || s.startsWith("!=", i)) {
                out.add(s.substring(i, i + 2)); i += 2; continue;
            }
            if (c == '(' || c == ')' || c == '!' || c == '<' || c == '>') { out.add(String.valueOf(c)); i++; continue; }
            int j = i;
            while (j < s.length() && (Character.isLetterOrDigit(s.charAt(j)) || s.charAt(j) == '.' || s.charAt(j) == '_')) j++;
            if (j == i) throw new IllegalStateException(where + ": unexpected '" + c + "' in condition");
            out.add(s.substring(i, j));
            i = j;
        }
        return out;
    }

    private static boolean or(List<String> t, int[] p, Vars v, String w) {
        boolean r = and(t, p, v, w);
        while (p[0] < t.size() && t.get(p[0]).equals("||")) { p[0]++; boolean b = and(t, p, v, w); r = r || b; }
        return r;
    }

    private static boolean and(List<String> t, int[] p, Vars v, String w) {
        boolean r = unary(t, p, v, w);
        while (p[0] < t.size() && t.get(p[0]).equals("&&")) { p[0]++; boolean b = unary(t, p, v, w); r = r && b; }
        return r;
    }

    private static boolean unary(List<String> t, int[] p, Vars v, String w) {
        if (p[0] >= t.size()) throw new IllegalStateException(w + ": condition ends too early");
        String tok = t.get(p[0]);
        if (tok.equals("!")) { p[0]++; return !unary(t, p, v, w); }
        if (tok.equals("(")) {
            p[0]++;
            boolean r = or(t, p, v, w);
            if (p[0] >= t.size() || !t.get(p[0]).equals(")")) throw new IllegalStateException(w + ": missing )");
            p[0]++;
            return r;
        }
        p[0]++;
        switch (tok) {
            case "FABRIC": return v.loader.equals("fabric") || v.loader.equals("quilt");
            case "QUILT": return v.loader.equals("quilt");
            case "NEOFORGE": return v.loader.equals("neoforge");
            case "MC":
            case "JAVA": {
                if (p[0] + 1 >= t.size()) throw new IllegalStateException(w + ": " + tok + " needs a comparison");
                String op = t.get(p[0]++);
                String rhs = t.get(p[0]++);
                int c = tok.equals("MC") ? compare(v.mc, rhs) : Integer.compare(v.java, Integer.parseInt(rhs));
                switch (op) {
                    case ">=": return c >= 0;
                    case "<=": return c <= 0;
                    case ">": return c > 0;
                    case "<": return c < 0;
                    case "==": return c == 0;
                    case "!=": return c != 0;
                    default: throw new IllegalStateException(w + ": unknown comparison " + op);
                }
            }
            default:
                throw new IllegalStateException(w + ": unknown name " + tok + " (use MC, JAVA, FABRIC, NEOFORGE or QUILT)");
        }
    }

    /** For Gradle's filter(): processes a whole file at once. Properties: mc, java, loader, file. */
    public static class Filter extends FilterReader {
        private String mc = "1.0";
        private String java = "8";
        private String loader = "fabric";
        private String file = "?";
        private Reader result;

        public Filter(Reader in) {
            super(in);
        }

        public void setMc(String mc) { this.mc = mc; }
        public void setJava(String java) { this.java = java; }
        public void setLoader(String loader) { this.loader = loader; }
        public void setFile(String file) { this.file = file; }

        private Reader result() throws IOException {
            if (result == null) {
                StringBuilder sb = new StringBuilder();
                char[] buf = new char[8192];
                int n;
                while ((n = in.read(buf)) > 0) sb.append(buf, 0, n);
                result = new StringReader(process(sb.toString(), new Vars(mc, Integer.parseInt(java), loader), file));
            }
            return result;
        }

        @Override public int read() throws IOException { return result().read(); }
        @Override public int read(char[] cbuf, int off, int len) throws IOException { return result().read(cbuf, off, len); }
        @Override public boolean ready() throws IOException { return result().ready(); }
        @Override public boolean markSupported() { return false; }
    }
}
