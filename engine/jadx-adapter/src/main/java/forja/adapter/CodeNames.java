package forja.adapter;

import forja.protocol.Range;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

/**
 * The names with non-ASCII characters in a class's Java (S2-21), outside its comments, strings and
 * chars. Read from the start of the code: a line alone does not say whether it is in a comment, and
 * one cut short may start inside a string.
 */
final class CodeNames {
    private CodeNames() {}

    /** {@link #nonAscii} of {@code code}, read once and only if asked for. */
    static Supplier<List<Range>> lazily(String code) {
        var kept = new ArrayList<List<Range>>(1);
        return () -> {
            if (kept.isEmpty()) kept.add(nonAscii(code));
            return kept.getFirst();
        };
    }

    /** Whether {@code code} has {@code name} as a whole identifier, wherever that is. */
    static boolean hasWord(String code, String name) {
        for (int at = code.indexOf(name); at >= 0; at = code.indexOf(name, at + 1)) {
            int end = at + name.length();
            if ((at == 0 || !Character.isJavaIdentifierPart(code.codePointBefore(at)))
                    && (end == code.length()
                            || !Character.isJavaIdentifierPart(code.codePointAt(end)))) {
                return true;
            }
        }
        return false;
    }

    static boolean ascii(String text) {
        for (int i = 0; i < text.length(); i++) if (text.charAt(i) > 0x7f) return false;
        return true;
    }

    static List<Range> nonAscii(String code) {
        var out = new ArrayList<Range>();
        int at = 0;
        while (at < code.length()) {
            int c = code.codePointAt(at);
            if (code.startsWith("//", at)) {
                at = after(code, "\n", at);
            } else if (code.startsWith("/*", at)) {
                at = after(code, "*/", at + 2);
            } else if (code.startsWith("\"\"\"", at)) {
                at = literalEnd(code, at + 3, "\"\"\"");
            } else if (c == '"' || c == '\'') {
                at = literalEnd(code, at + 1, String.valueOf((char) c));
            } else if (Character.isJavaIdentifierPart(c)) {
                int start = at;
                boolean odd = false;
                while (at < code.length()
                        && Character.isJavaIdentifierPart(c = code.codePointAt(at))) {
                    odd |= c > 0x7f;
                    at += Character.charCount(c);
                }
                if (odd) out.add(new Range(start, at));
            } else {
                at += Character.charCount(c);
            }
        }
        return out;
    }

    private static int after(String code, String end, int from) {
        int at = code.indexOf(end, from);
        return at < 0 ? code.length() : at + end.length();
    }

    /** After the quote that closes a literal whose text starts at {@code from}, escapes skipped. */
    private static int literalEnd(String code, int from, String quote) {
        for (int i = from; i < code.length(); i++) {
            if (code.charAt(i) == '\\') i++;
            else if (code.startsWith(quote, i)) return i + quote.length();
            // Only a text block runs over lines.
            else if (quote.length() == 1 && code.charAt(i) == '\n') return i;
        }
        return code.length();
    }
}
