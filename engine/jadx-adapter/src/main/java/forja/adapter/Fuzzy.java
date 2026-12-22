package forja.adapter;

/**
 * Fuzzy matching of names for "go to class or symbol" (S2-05): the letters of the query in order,
 * not necessarily together, case-insensitive. {@code BarAct} and {@code BA} find {@code
 * BarcodeActivity}. Matches at the start of words (the humps of camelCase, after {@code _} or
 * {@code $}), letters together, and prefixes score higher; longer names a little lower. A capital
 * in the query asks for the start of a word, as in IntelliJ: after a small letter (a hump, the
 * {@code C} of {@code onCreate}) it must fall on one, or the name does not match; otherwise (the
 * first letter, or {@code URL}) it only scores lower if it does not.
 *
 * <p>Built for a few hundred thousand names per keystroke: a name is turned down by a mask of the
 * letters it holds before any letter is compared, and a search allocates nothing per name (see
 * {@link Matcher}).
 */
final class Fuzzy {
    private Fuzzy() {}

    static final int MAX_QUERY = 64;

    private static final int PER_LETTER = 16;
    private static final int WORD_START = 24;
    private static final int FIRST_LETTER = 8;
    private static final int TOGETHER = 12;
    private static final int SAME_CASE = 2;
    private static final int PREFIX = 40;
    private static final int WHOLE = 100;
    private static final int MAX_GAP_COST = 8;
    private static final int CAPITAL_NOT_AT_WORD = 40;

    /**
     * A query, ready to match: lowercased, the mask of its letters, and which letters are humps (a
     * capital after a letter that is not), which must fall on the start of a word.
     */
    record Query(String text, char[] lower, long mask, boolean[] humps) {}

    /** A name that matched: its score and the positions of the query's letters in it. */
    record Match(int score, int[] marks) {}

    static Query query(String text) {
        String t = text.length() > MAX_QUERY ? text.substring(0, MAX_QUERY) : text;
        char[] lower = new char[t.length()];
        boolean[] humps = new boolean[t.length()];
        for (int i = 0; i < lower.length; i++) {
            lower[i] = Character.toLowerCase(t.charAt(i));
            humps[i] =
                    i > 0
                            && Character.isUpperCase(t.charAt(i))
                            && !Character.isUpperCase(t.charAt(i - 1));
        }
        return new Query(t, lower, maskOf(new String(lower)), humps);
    }

    /** One bit per letter, digit, {@code _} and {@code $}; every other character shares a bit. */
    static long maskOf(String name) {
        long mask = 0;
        for (int i = 0; i < name.length(); i++) mask |= bit(lower(name.charAt(i)));
        return mask;
    }

    private static long bit(char c) {
        if (c >= 'a' && c <= 'z') return 1L << (c - 'a');
        if (c >= '0' && c <= '9') return 1L << (26 + c - '0');
        if (c == '_') return 1L << 36;
        if (c == '$') return 1L << 37;
        return 1L << 38;
    }

    /** Whether the name may hold the query's letters: none of them is missing. */
    static boolean mayMatch(Query q, long nameMask) {
        return (q.mask() & ~nameMask) == 0;
    }

    /** What {@link Matcher#score} answers for a name that does not match. */
    static final int NO_MATCH = Integer.MIN_VALUE;

    /** How {@code name} matches the query, or null (see {@link Matcher}). */
    static Match match(Query q, String name) {
        var matcher = new Matcher(q);
        int score = matcher.score(name);
        return score == NO_MATCH ? null : new Match(score, matcher.marks());
    }

    /**
     * Matches names against one query, reusing its buffers: a search scores hundreds of thousands
     * of names and must not allocate for each. Three readings of each name are tried and the best
     * kept: the leftmost letters; one that takes the start of a word when it can (so {@code bact}
     * is <b>B</b>arcode<b>Act</b>ivity rather than <b>Ba</b>r<b>c</b>ode...<b>t</b>); and one that
     * keeps the letters together when it can. Not thread-safe: one per search.
     */
    static final class Matcher {
        private final Query q;
        private final char[] p;
        private final boolean[] humps;
        private final int[] latest;
        private final int[][] readings;
        private int best;

        Matcher(Query q) {
            this.q = q;
            this.p = q.lower();
            this.humps = q.humps();
            this.latest = new int[p.length];
            this.readings = new int[3][p.length];
        }

        /**
         * The name's score, or {@link #NO_MATCH}; the best reading's marks are then {@link #marks}.
         */
        int score(String name) {
            int m = p.length;
            int n = name.length();
            if (m == 0 || m > n) return NO_MATCH;
            // The last place each letter can take with the rest still matching after it.
            int j = n - 1;
            for (int i = m - 1; i >= 0; i--) {
                while (j >= 0 && !fits(name, j, i)) j--;
                if (j < 0) return NO_MATCH;
                latest[i] = j--;
            }
            // Every reading takes, for each letter, a place no later than `latest`: the rest fits.
            int[] leftmost = readings[0];
            int at = 0;
            for (int i = 0; i < m; i++) {
                while (!fits(name, at, i)) at++;
                leftmost[i] = at++;
            }
            pick(name, readings[1], true);
            pick(name, readings[2], false);
            int top = NO_MATCH;
            for (int r = 0; r < readings.length; r++) {
                int s = Fuzzy.score(q, name, readings[r]);
                if (s > top) {
                    top = s;
                    best = r;
                }
            }
            return top;
        }

        /** Whether the query's letter {@code i} can be the name's letter {@code k}. */
        private boolean fits(String name, int k, int i) {
            return lower(name.charAt(k)) == p[i] && (!humps[i] || wordStart(name, k));
        }

        /** The positions of the query's letters in the last name that matched. */
        int[] marks() {
            return readings[best].clone();
        }

        /**
         * A reading that takes, for each letter, the start of a word or the place right after the
         * previous letter, in the order {@code wordsFirst} says, and else the first place it can.
         */
        private void pick(String name, int[] marks, boolean wordsFirst) {
            int at = 0;
            for (int i = 0; i < p.length; i++) {
                boolean next = i > 0 && at <= latest[i] && fits(name, at, i);
                int word = -1;
                for (int k = at; k <= latest[i]; k++) {
                    if (lower(name.charAt(k)) == p[i] && wordStart(name, k)) {
                        word = k;
                        break;
                    }
                }
                int choice = wordsFirst ? (word >= 0 ? word : next ? at : -1) : (next ? at : word);
                if (choice < 0) {
                    choice = at;
                    while (!fits(name, choice, i)) choice++;
                }
                marks[i] = choice;
                at = choice + 1;
            }
        }
    }

    /**
     * The most a name of {@code length} letters could score for the query: every letter at the
     * start of a word, together, in the same case, as a prefix. A search skips the names that could
     * not beat what it has kept.
     */
    static int bestPossible(Query q, int length) {
        int m = q.lower().length;
        if (m == 0 || m > length) return NO_MATCH;
        int s = m * (PER_LETTER + WORD_START + SAME_CASE) + FIRST_LETTER + (m - 1) * TOGETHER;
        s += PREFIX + (m == length ? WHOLE : 0);
        return s - length / 4;
    }

    /** Lower case, quickly for ASCII, which most names are. */
    private static char lower(char c) {
        if (c < 128) return c >= 'A' && c <= 'Z' ? (char) (c + 32) : c;
        return Character.toLowerCase(c);
    }

    private static int score(Query q, String name, int[] marks) {
        int s = 0;
        for (int i = 0; i < marks.length; i++) {
            int k = marks[i];
            s += PER_LETTER;
            if (wordStart(name, k)) s += WORD_START + (k == 0 ? FIRST_LETTER : 0);
            if (i > 0) {
                int gap = k - marks[i - 1] - 1;
                s += gap == 0 ? TOGETHER : -Math.min(gap, MAX_GAP_COST);
            }
            char typed = q.text().charAt(i);
            if (name.charAt(k) == typed) s += SAME_CASE;
            // A capital in the query asks for the start of a word: BA is Barcode Activity.
            if (Character.isUpperCase(typed) && !wordStart(name, k)) s -= CAPITAL_NOT_AT_WORD;
        }
        if (marks[marks.length - 1] == marks.length - 1) {
            s += PREFIX;
            if (marks.length == name.length()) s += WHOLE;
        }
        return s - name.length() / 4;
    }

    /** The start of a word: the first letter, a capital after a small letter, or after a sign. */
    static boolean wordStart(String name, int k) {
        if (k == 0) return true;
        // By code point: half a surrogate pair is no letter, and would end a word (S2-21).
        int c = name.codePointAt(k);
        int before = name.codePointBefore(k);
        if (Character.isUpperCase(c) && !Character.isUpperCase(before)) return true;
        if (Character.isDigit(c) && !Character.isDigit(before)) return true;
        return !Character.isLetterOrDigit(before) && Character.isLetterOrDigit(c);
    }
}
