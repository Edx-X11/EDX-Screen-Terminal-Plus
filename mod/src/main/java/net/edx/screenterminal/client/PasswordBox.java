package net.edx.screenterminal.client;

import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.Style;
import net.minecraft.util.FormattedCharSequence;

/** A text box that shows dots instead of the password (handy when streaming). */
public final class PasswordBox extends EditBox {
    public PasswordBox(Font font, int x, int y, int width, int height, Component message) {
        super(font, x, y, width, height, message);
        addFormatter((text, firstCharIndex) -> FormattedCharSequence.forward("•".repeat(text.length()), Style.EMPTY));
    }
}
