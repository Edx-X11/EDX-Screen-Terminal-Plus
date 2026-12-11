package net.edx.screenterminal.ui;

/** What a page needs from the game. Each Minecraft version and loader supplies one. */
public interface Host {
    /** Leaves the page (back to the screen it was opened from). */
    void leave();

    /** Swaps this page for another one in the same screen. */
    void showPage(Page page);

    void copyToClipboard(String text);

    String readClipboard();

    /** Runs on the game's main thread. */
    void runOnMain(Runnable r);

    /** A singleplayer world is open. */
    boolean worldOpen();

    boolean worldPublished();

    int worldPort();

    /** Opens the singleplayer world to other players. False if the port couldn't be opened. */
    boolean publishWorld(boolean cheats, int port);
}
