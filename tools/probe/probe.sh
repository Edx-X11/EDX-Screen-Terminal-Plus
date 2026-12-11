#!/usr/bin/env bash
# Prints the real API of one Minecraft version + loader, so the multi-version code is written
# against facts, not guesses. Usage: probe.sh <fabric|neoforge> <mc> <loader-artifact-version> <java>
set -u
KIND=$1; MC=$2; DEP=$3; JAVA=$4
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
W=/tmp/probe-$KIND-$MC
rm -rf "$W"; mkdir -p "$W/src/main/java/p"
echo "package p; public class Hello { public static void main(String[] a) { System.out.println(java.util.Arrays.asList(a)); } }" > "$W/src/main/java/p/Hello.java"
OBF=1; case "$MC" in 26.*) OBF=0;; esac
if [ "$KIND" = fabric ]; then
  PLUGIN=net.fabricmc.fabric-loom; [ $OBF = 1 ] && PLUGIN=net.fabricmc.fabric-loom-remap
  cat > "$W/settings.gradle" <<S
pluginManagement { repositories { maven { url = 'https://maven.fabricmc.net/' }; mavenCentral(); gradlePluginPortal() } }
rootProject.name = 'probe'
S
  MAP=""; MI=implementation
  [ $OBF = 1 ] && MAP="mappings loom.officialMojangMappings()" && MI=modImplementation
  cat > "$W/build.gradle" <<B
plugins { id '$PLUGIN' version '1.19-SNAPSHOT' }
dependencies {
  minecraft "com.mojang:minecraft:$MC"
  $MAP
  $MI "net.fabricmc:fabric-loader:0.20.1"
  $MI "net.fabricmc.fabric-api:fabric-api:$DEP"
}
tasks.withType(JavaCompile).configureEach { options.release = $JAVA }
tasks.register('printCp') { def cp = configurations.compileClasspath; doLast { cp.files.each { println "CP " + it } } }
B
else
  cat > "$W/settings.gradle" <<S
pluginManagement { repositories { maven { url = 'https://maven.neoforged.net/releases' }; mavenCentral(); gradlePluginPortal() } }
rootProject.name = 'probe'
S
  cat > "$W/build.gradle" <<B
buildscript {
  repositories { gradlePluginPortal(); maven { url = 'https://maven.neoforged.net/releases' } }
  dependencies { classpath 'net.neoforged.moddev:net.neoforged.moddev.gradle.plugin:2.0.+' }
}
apply plugin: 'net.neoforged.moddev'
repositories { mavenCentral() }
java { toolchain { languageVersion = JavaLanguageVersion.of($JAVA) } }
neoForge { version = '$DEP' }
tasks.register('printCp') { def cp = configurations.compileClasspath; doLast { cp.files.each { println "CP " + it } } }
B
fi
echo "org.gradle.java.installations.fromEnv=JAVA_HOME_8_X64,JAVA_HOME_16_X64,JAVA_HOME_17_X64,JAVA_HOME_21_X64,JAVA_HOME_25_X64" > "$W/gradle.properties"
cd "$W"
echo "=== PLUGIN-VERSIONS"
"$ROOT/mod/gradlew" -q --no-configuration-cache buildEnvironment 2>&1 | grep -iE "loom|moddev" | head -5
echo "=== COMPILE"
"$ROOT/mod/gradlew" --no-configuration-cache compileJava 2>&1 | tail -15
"$ROOT/mod/gradlew" -q --no-configuration-cache printCp > cp.txt 2>cp.err || { echo "printCp failed"; tail -30 cp.err; }
CP=$(grep '^CP ' cp.txt | cut -c4- | tr '\n' ':')
echo "=== JARS"
grep '^CP ' cp.txt | sed 's#.*/##' | grep -viE "^(asm|guava|gson|commons|log4j|slf4j|jopt|netty|fastutil|icu4j|oshi|jna|lwjgl|brigadier|datafixerupper|authlib|text2speech|jtracy|httpclient|httpcore|failureaccess|jsr305|org\.|mixin|sponge|jackson|night-config|bus|coremods|modlauncher|securejarhandler|nashorn|antlr|unsafe|typetools|eventbus|jarjar|accesstransformers)" | head -60
show() { # class [grep-filter]
  local out; out=$(javap -protected -cp "$CP" "$1" 2>/dev/null) || { echo "--- $1: MISSING"; return; }
  echo "--- $1"
  if [ -n "${2:-}" ]; then echo "$out" | grep -E "$2"; else echo "$out"; fi
}
echo "=== API"
show net.minecraft.client.gui.screens.Screen "render|extract|init\(|tick|onClose|removed|keyPressed|charTyped|mouseClicked|mouseReleased|mouseScrolled|mouseDragged|isPauseScreen|Screen\(|minecraft|font|width|height|addRenderableWidget|addButton|clearWidgets|children|setInitialFocus"
show net.minecraft.client.gui.Font "width\(|draw|split|plainSubstr|lineHeight"
show net.minecraft.client.gui.GuiComponent "fill"
show net.minecraft.client.gui.GuiGraphics "fill\(|drawString|text\(|pose"
show net.minecraft.client.gui.GuiGraphicsExtractor "fill\(|text\(|drawString"
show net.minecraft.client.KeyMapping "KeyMapping\(|consumeClick|Category"
show 'net.minecraft.client.KeyMapping$Category' ""
show com.mojang.blaze3d.platform.InputConstants "KEY_J|KEYSYM|Type"
show 'com.mojang.blaze3d.platform.InputConstants$Type' "KEYSYM"
show net.minecraft.client.Minecraft "setScreen|Screen screen|Gui gui|keyboardHandler|getSingleplayerServer|hasSingleplayerServer|gameMode|execute|getInstance|isLocalServer"
show net.minecraft.client.Gui "setScreen|screen\("
show net.minecraft.client.server.IntegratedServer "publish|isPublished|getPort"
show net.minecraft.server.MinecraftServer "publish|isPublished|getPort|MultiplayerScope"
show 'net.minecraft.server.MinecraftServer$MultiplayerScope' ""
show net.minecraft.client.multiplayer.MultiPlayerGameMode "getPlayerMode"
show net.minecraft.network.chat.Component "literal|translatable|nullToEmpty"
show net.minecraft.network.chat.TextComponent "TextComponent\("
show net.minecraft.network.chat.TranslatableComponent "TranslatableComponent\("
show net.minecraft.client.gui.components.Button "Button\(|builder|active"
show 'net.minecraft.client.gui.components.Button$Builder' "bounds|build|pos|size"
show net.minecraft.client.gui.components.AbstractWidget "active|AbstractWidget\("
show net.minecraft.client.input.KeyEvent ""
show net.minecraft.client.input.CharacterEvent ""
show net.minecraft.client.input.MouseButtonEvent ""
show net.minecraft.client.input.MouseButtonInfo ""
show net.minecraft.client.KeyboardHandler "setClipboard"
show net.minecraft.client.gui.screens.PauseScreen "PauseScreen\("
show net.minecraft.world.level.GameType "SURVIVAL|CREATIVE"
for c in net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper \
  net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents 'net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents$EndTick' \
  net.fabricmc.fabric.api.event.client.ClientTickCallback net.fabricmc.fabric.api.client.screen.v1.ScreenEvents 'net.fabricmc.fabric.api.client.screen.v1.ScreenEvents$AfterInit' \
  net.fabricmc.fabric.api.client.screen.v1.Screens net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents \
  net.fabricmc.loader.api.FabricLoader \
  net.neoforged.fml.common.Mod net.neoforged.fml.ModContainer net.neoforged.bus.api.IEventBus net.neoforged.neoforge.common.NeoForge \
  net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent 'net.neoforged.neoforge.client.event.ScreenEvent$Init$Post' 'net.neoforged.neoforge.client.event.ScreenEvent$Init' net.neoforged.neoforge.client.event.ScreenEvent \
  'net.neoforged.neoforge.client.event.ClientTickEvent$Post' 'net.neoforged.neoforge.event.TickEvent$ClientTickEvent' net.neoforged.neoforge.event.server.ServerStoppingEvent \
  net.neoforged.fml.loading.FMLPaths net.neoforged.fml.common.EventBusSubscriber net.neoforged.api.distmarker.Dist; do show "$c" ""; done
echo "=== END"
echo "=== API2"
show net.minecraft.client.gui.components.events.GuiEventListener "mouse|key|char|isMouseOver|setFocused|isFocused"
show net.minecraft.client.gui.components.events.ContainerEventHandler "mouse|key|char"
show net.minecraft.client.gui.components.events.AbstractContainerEventHandler "mouse|key|char"
show net.minecraft.client.gui.screens.Screen "minecraft|font|init\(|Screen\(|shouldCloseOnEsc|renderBackground|extractBackground|added|resize|rebuildWidgets"
show net.minecraft.client.gui.Gui "setScreen|screen\("
show net.minecraft.client.gui.screens.TitleScreen "TitleScreen\("
show net.minecraft.client.Options "keyMappings|KeyMapping\[\]"
show net.minecraft.client.Minecraft "options|stop\(|getWindow|isRunning|level|player|delayCrash|emergencySave"
show net.minecraft.network.chat.Component "static"
show net.minecraft.client.KeyboardHandler "Clipboard"
show com.mojang.blaze3d.platform.Window "getGuiScaledWidth|getGuiScaledHeight"
show net.minecraft.client.gui.screens.ConnectScreen "ConnectScreen\("
show net.minecraft.client.gui.screens.worldselection.CreateWorldScreen "openFresh|CreateWorldScreen\("
show net.neoforged.fml.ModContainer "getEventBus|getModId"
show 'net.neoforged.fml.common.EventBusSubscriber$Bus' ""
show net.neoforged.neoforge.client.event.ScreenEvent "getScreen"
echo "=== END2"
