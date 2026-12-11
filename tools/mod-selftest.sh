#!/usr/bin/env bash
# Starts a real Minecraft client with the mod on a virtual screen (run it under xvfb-run), lets the
# mod's self-test drive it, and takes a screenshot each time the test asks for one.
# Usage: mod-selftest.sh <fabric|neoforge> <mc> [extra gradle args...]
# Needs EDX_PANEL_URL (a test panel) for the panel steps. Exit code 0 only on PASS.
set -u
LOADER=$1; MC=$2; shift 2
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=/tmp/edx-selftest-$LOADER-$MC
rm -rf "$OUT"; mkdir -p "$OUT/shots"
export EDX_SELFTEST="$OUT/result.txt"
cd "$ROOT/mod"
TASK=runClient
# Without CI set, Loom doesn't start its own hidden screen, so the game draws on ours (for
# screenshots). EDX_LOOM_XVFB=1 keeps Loom's own screen instead.
if [ "${EDX_LOOM_XVFB:-}" = 1 ]; then UNSET=""; else UNSET="-u CI"; fi
env $UNSET ./gradlew -p "$LOADER" -Pmc="$MC" "$@" --console=plain $TASK > "$OUT/game.log" 2>&1 &
GAME=$!
( sleep 90; echo "virtual screens:"; ps -eo args | grep -i "[X]vfb" ) &
seen=0
deadline=$(( $(date +%s) + 900 ))
while kill -0 $GAME 2>/dev/null; do
  shots=$(grep -o "EDX-SELFTEST SHOT [a-z0-9-]*" "$OUT/game.log" | awk '{print $3}')
  n=$(echo "$shots" | grep -c . || true)
  if [ "$n" -gt "$seen" ]; then
    name=$(echo "$shots" | sed -n "${n}p")
    sleep 1.2
    WIN=$(xwininfo -root -tree 2>/dev/null | grep -iE '"Minecraft' | head -1 | awk '{print $1}')
    if [ -n "$WIN" ]; then import -window "$WIN" "$OUT/shots/$n-$name.png" 2>/dev/null; fi
    [ -s "$OUT/shots/$n-$name.png" ] || xwd -root -silent | convert xwd:- "$OUT/shots/$n-$name.png"
    echo "screenshot $n-$name (window ${WIN:-root}, mean $(convert "$OUT/shots/$n-$name.png" -format '%[fx:mean]' info: 2>/dev/null))"
    [ "$n" = 1 ] && xwininfo -root -tree 2>/dev/null | grep -iE 'minecraft|glfw' | head -5
    seen=$n
  fi
  if grep -qE "^Failed to create a window:" "$OUT/game.log" || { grep -q "Failed to create backend Vulkan" "$OUT/game.log" && grep -q "Failed to create backend OpenGL" "$OUT/game.log"; }; then
    echo "The virtual screen couldn't give the game a window (a CI graphics problem, not the mod)."
    grep -iE "backend|vulkan|opengl|glx|renderer|window" "$OUT/game.log" | grep -v "^\s*at " | head -25
    pkill -f "net.fabricmc|org.quiltmc|cpw.mods|neoforged|devlaunchinjector"; kill $GAME; wait $GAME; exit 3
  fi
  if [ "$(date +%s)" -gt $deadline ]; then echo "Timed out after 15 minutes"; pkill -f "net.fabricmc|org.quiltmc|cpw.mods|neoforged|devlaunchinjector" ; kill $GAME; break; fi
  sleep 0.4
done
wait $GAME; CODE=$?
echo "----- graphics"
grep -iE "backend|vulkan device|opengl|renderer" "$OUT/game.log" | grep -v "^\s*at " | head -8
echo "----- self-test log"
grep "EDX-SELFTEST" "$OUT/game.log" | sed 's/.*EDX-SELFTEST /  /'
if grep -q "^PASS" "$EDX_SELFTEST" 2>/dev/null; then
  echo "SELF-TEST PASSED ($LOADER $MC)"
  exit 0
fi
echo "SELF-TEST FAILED ($LOADER $MC, gradle exit $CODE). Last lines of the game log:"
grep -E "Loading [0-9]+ mods|edx_screen_terminal|EDX Screen Terminal" "$OUT/game.log" | head -20; tail -150 "$OUT/game.log"
exit 1
