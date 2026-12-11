import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class EdxPreprocessorTest {
    private static String run(String src, String mc, String loader) {
        return EdxPreprocessor.process(src, new EdxPreprocessor.Vars(mc, 21, loader), "T.java");
    }

    @Test
    void versions() {
        assertTrue(EdxPreprocessor.compare("26.1.2", "1.21.11") > 0);
        assertTrue(EdxPreprocessor.compare("1.21.11", "1.21.9") > 0);
        assertEquals(0, EdxPreprocessor.compare("1.20", "1.20.0"));
        assertTrue(EdxPreprocessor.compare("1.14.4", "1.16") < 0);
    }

    @Test
    void branches() {
        String src = "a\n//#if MC >= 1.20.2 && FABRIC\nnew\n//#elif MC >= 1.16\nmid\n//#else\nold\n//#endif\nz";
        assertEquals("a\n\nnew\n\n\n\n\n\nz", run(src, "1.21.1", "fabric"));
        assertEquals("a\n\n\n\nmid\n\n\n\nz", run(src, "1.21.1", "neoforge"));
        assertEquals("a\n\n\n\nmid\n\n\n\nz", run(src, "1.18.2", "fabric"));
        assertEquals("a\n\n\n\n\n\nold\n\nz", run(src, "1.14.4", "quilt"));
    }

    @Test
    void nestingAndOperators() {
        String src = "//#if !NEOFORGE\nf\n//#if QUILT || (MC < 1.17 && JAVA == 21)\nq\n//#endif\n//#endif";
        assertEquals("\nf\n\nq\n\n", run(src, "1.16.5", "fabric"));
        assertEquals("\nf\n\n\n\n", run(src, "1.20.1", "fabric"));
        assertEquals("\n\n\n\n\n", run(src, "1.16.5", "neoforge"));
        assertEquals("\nf\n\nq\n\n", run(src, "26.3", "quilt"));
    }

    @Test
    void mistakesAreReported() {
        assertThrows(IllegalStateException.class, () -> run("//#if MC >= 1.20\nx", "1.20", "fabric"));
        assertThrows(IllegalStateException.class, () -> run("//#endif", "1.20", "fabric"));
        assertThrows(IllegalStateException.class, () -> run("//#if FORGE\n//#endif", "1.20", "fabric"));
        assertThrows(IllegalStateException.class, () -> run("//#if MC >= 1.20\n//#else\n//#else\n//#endif", "1.20", "fabric"));
        assertThrows(IllegalStateException.class, () -> run("//#iff MC >= 1.20", "1.20", "fabric"));
    }
}
