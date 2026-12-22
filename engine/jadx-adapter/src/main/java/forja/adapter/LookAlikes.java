package forja.adapter;

/**
 * Letters of other scripts drawn like an ASCII one (S2-21): {@code MainАctivity} with a Cyrillic А
 * reads as {@code MainActivity}, so filtering and "go to symbol" find it when typing Latin letters.
 *
 * <p>Written by hand: only pairs that look the same in a monospaced sans. Each case by its own
 * shape (В looks like B, в does not look like b), so fold before changing case. One char to one
 * char, so positions in the folded text are positions in the real one.
 */
final class LookAlikes {
    private LookAlikes() {}

    /** The ASCII letter {@code c} is drawn like, or {@code c} itself. */
    static char fold(char c) {
        if (c < 0x370) return c; // ASCII and Latin: the fast way out
        if (c >= '\uFF21' && c <= '\uFF3A') return (char) (c - '\uFF21' + 'A'); // fullwidth
        if (c >= '\uFF41' && c <= '\uFF5A') return (char) (c - '\uFF41' + 'a');
        return switch (c) {
            // Cyrillic capitals
            case '\u0410' -> 'A';
            case '\u0412' -> 'B';
            case '\u0421' -> 'C';
            case '\u0415' -> 'E';
            case '\u041D' -> 'H';
            case '\u0406' -> 'I';
            case '\u0408' -> 'J';
            case '\u041A' -> 'K';
            case '\u041C' -> 'M';
            case '\u041E' -> 'O';
            case '\u0420' -> 'P';
            case '\u051A' -> 'Q';
            case '\u0405' -> 'S';
            case '\u0422' -> 'T';
            case '\u051C' -> 'W';
            case '\u0425' -> 'X';
            case '\u0423', '\u04AE' -> 'Y';
            // Cyrillic small letters
            case '\u0430' -> 'a';
            case '\u0441' -> 'c';
            case '\u0501' -> 'd';
            case '\u0435' -> 'e';
            case '\u04BB' -> 'h';
            case '\u0456' -> 'i';
            case '\u0458' -> 'j';
            case '\u043E' -> 'o';
            case '\u0440' -> 'p';
            case '\u051B' -> 'q';
            case '\u0455' -> 's';
            case '\u051D' -> 'w';
            case '\u0445' -> 'x';
            case '\u0443' -> 'y';
            // Greek capitals
            case '\u0391' -> 'A';
            case '\u0392' -> 'B';
            case '\u03F9' -> 'C';
            case '\u0395' -> 'E';
            case '\u0397' -> 'H';
            case '\u0399' -> 'I';
            case '\u039A' -> 'K';
            case '\u039C' -> 'M';
            case '\u039D' -> 'N';
            case '\u039F' -> 'O';
            case '\u03A1' -> 'P';
            case '\u03A4' -> 'T';
            case '\u03A7' -> 'X';
            case '\u03A5' -> 'Y';
            case '\u0396' -> 'Z';
            // Greek small letters
            case '\u03F2' -> 'c';
            case '\u03F3' -> 'j';
            case '\u03BF' -> 'o';
            case '\u03BD' -> 'v';
            default -> c;
        };
    }

    /** {@code text} with its look-alikes folded; the same instance when it has none. */
    static String fold(String text) {
        for (int i = 0; i < text.length(); i++) {
            if (fold(text.charAt(i)) == text.charAt(i)) continue;
            char[] out = text.toCharArray();
            for (int k = i; k < out.length; k++) out[k] = fold(out[k]);
            return new String(out);
        }
        return text;
    }

    /**
     * Lower case, code point by code point, so that the positions found hold in the text as
     * written: lowercasing the whole text makes U+0130 two chars. Answers {@code text} itself if
     * unchanged.
     */
    static String lower(String text) {
        int at = 0;
        while (at < text.length()) {
            int c = text.codePointAt(at);
            if (Character.toLowerCase(c) != c) break;
            at += Character.charCount(c);
        }
        if (at == text.length()) return text;
        var out = new StringBuilder(text.length()).append(text, 0, at);
        text.substring(at).codePoints().forEach(c -> out.appendCodePoint(Character.toLowerCase(c)));
        return out.toString();
    }
}
