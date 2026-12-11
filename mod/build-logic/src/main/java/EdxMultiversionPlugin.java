import org.gradle.api.GradleException;
import org.gradle.api.Plugin;
import org.gradle.api.Project;
import org.gradle.api.file.DuplicatesStrategy;
import org.gradle.api.plugins.ExtraPropertiesExtension;
import org.gradle.api.plugins.JavaPluginExtension;
import org.gradle.api.tasks.SourceSet;
import org.gradle.api.tasks.Sync;
import org.gradle.api.tasks.compile.JavaCompile;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Properties;

/**
 * Applied by the Fabric and NeoForge builds. With {@code -Pmc=1.20.1} it:
 * <ul>
 *   <li>reads {@code versions/1.20.1.properties} into project properties (java, fabric_api, ...);</li>
 *   <li>runs the shared {@code src/main/java} through {@link EdxPreprocessor} for that version and
 *       loader, into {@code build/edx/java}, and compiles that;</li>
 *   <li>compiles for the Java version that Minecraft version runs on.</li>
 * </ul>
 * The loader comes from the build that applies it ({@code ext.edxLoader}, default fabric).
 */
public class EdxMultiversionPlugin implements Plugin<Project> {
    @Override
    public void apply(Project project) {
        File modRoot = project.getProjectDir().getParentFile();
        Object mcProp = project.findProperty("mc");
        String mc = mcProp == null ? "26.3" : mcProp.toString();
        File versionFile = new File(modRoot, "versions/" + mc + ".properties");
        if (!versionFile.isFile()) throw new GradleException("No versions/" + mc + ".properties. Pick one of the files in mod/versions (for example -Pmc=1.20.1).");
        Properties p = new Properties();
        try (InputStream in = new FileInputStream(versionFile)) {
            p.load(in);
        } catch (IOException e) {
            throw new GradleException("Can't read " + versionFile, e);
        }
        ExtraPropertiesExtension ext = project.getExtensions().getExtraProperties();
        // -Pneoforge=... (or any other key) on the command line wins over the file
        Map<String, String> given = project.getGradle().getStartParameter().getProjectProperties();
        for (String k : p.stringPropertyNames()) if (!given.containsKey(k)) ext.set(k, p.getProperty(k).trim());
        ext.set("mc", mc);
        final int javaVer = Integer.parseInt(p.getProperty("java", "21").trim());
        final String loader = ext.has("edxLoader") ? String.valueOf(ext.get("edxLoader")) : "fabric";

        project.getPluginManager().apply("java");
        final File out = new File(project.getLayout().getBuildDirectory().get().getAsFile(), "edx/java");
        Sync pre = project.getTasks().register("preprocessJava", Sync.class, t -> {
            t.setGroup("build");
            t.setDescription("Turns the shared source into the code for Minecraft " + mc + " (" + loader + ")");
            t.from(new File(modRoot, "src/main/java"));
            t.into(out);
            t.setDuplicatesStrategy(DuplicatesStrategy.FAIL);
            t.getInputs().property("mc", mc);
            t.getInputs().property("java", javaVer);
            t.getInputs().property("loader", loader);
            t.eachFile(f -> {
                Map<String, Object> props = new HashMap<>();
                props.put("mc", mc);
                props.put("java", String.valueOf(javaVer));
                props.put("loader", loader);
                props.put("file", f.getPath());
                f.filter(props, EdxPreprocessor.Filter.class);
            });
        }).get();
        JavaPluginExtension jx = project.getExtensions().getByType(JavaPluginExtension.class);
        SourceSet main = jx.getSourceSets().getByName("main");
        main.getJava().setSrcDirs(Collections.singletonList(out));
        main.getResources().setSrcDirs(Collections.singletonList(new File(modRoot, "src/main/resources")));
        SourceSet test = jx.getSourceSets().getByName("test");
        test.getJava().setSrcDirs(Collections.singletonList(new File(modRoot, "src/test/java")));
        project.getTasks().named("compileJava").configure(t -> t.dependsOn(pre));
        project.getTasks().matching(t -> t.getName().equals("sourcesJar")).configureEach(t -> t.dependsOn(pre));
        project.getTasks().withType(JavaCompile.class).configureEach(t -> {
            t.getOptions().getRelease().set(javaVer);
            t.getOptions().setEncoding("UTF-8");
            t.getOptions().getCompilerArgs().add("-Xlint:-options");
        });
        project.getLogger().lifecycle("E_DX SCREEN TERMINAL PLUS: Minecraft " + mc + ", " + loader + ", Java " + javaVer);
    }
}
