package forja.adapter;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.function.IntFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;
import org.jetbrains.annotations.Nullable;

/**
 * What a search looks for (S2-07): a text or a regular expression, compiled once and then used from
 * any thread. A match never crosses a line and is never empty.
 *
 * <p>A regular expression typed by the user can backtrack for years, and Java cannot interrupt one:
 * it reads the text through a {@link CharSequence} that throws once the item's time is up, or the
 * request is cancelled.
 */
public final class TextMatcher {

    /** The time one item (a class, a file, a name) gets. */
    private static final long ITEM_DEADLINE_NANOS = TimeUnit.SECONDS.toNanos(2);

    /** The time one name gets: it is short, and there are hundreds of thousands. */
    private static final long NAME_DEADLINE_NANOS = TimeUnit.MILLISECONDS.toNanos(100);

    /** A position that is not between two characters of a word: a whole word starts and ends so. */
    private static final String EDGE = "(?!(?<=[\\p{L}\\p{Nd}_])(?=[\\p{L}\\p{Nd}_]))";

    /** Matches counted in one item; past it, counting stops. */
    static final int MAX_COUNT = 10_000;

    /** Characters read between two looks at the clock and the cancellation. */
    private static final int CHECK_EVERY = 4096;

    /** The item took too long, or recursed too deep: it counts as not searched. */
    static final class TooSlowException extends RuntimeException {
        private static final long serialVersionUID = 1L;

        TooSlowException(Throwable cause) {
            super("The expression takes too long on this text", cause);
        }
    }

    /**
     * The matches of an item.
     *
     * @param ranges the first ones, as {@code {start, end}}
     * @param count how many there are, up to {@link #MAX_COUNT}
     */
    record Matches(List<int[]> ranges, int count) {}

    private final String literal; // searched with indexOf; unused with a pattern
    private final @Nullable Pattern pattern; // null: a literal matching case
    private final boolean byLine;
    private final boolean wholeWord;
    private final long deadlineNanos;

    private TextMatcher(
            String literal,
            @Nullable Pattern pattern,
            boolean byLine,
            boolean wholeWord,
            long deadlineNanos) {
        this.literal = literal;
        this.pattern = pattern;
        this.byLine = byLine;
        this.wholeWord = wholeWord;
        this.deadlineNanos = deadlineNanos;
    }

    /**
     * @throws PatternSyntaxException if {@code regex} and the query is not a valid expression
     */
    public static TextMatcher compile(
            String query, boolean matchCase, boolean wholeWord, boolean regex) {
        return compile(query, matchCase, wholeWord, regex, ITEM_DEADLINE_NANOS);
    }

    /** With the time an item gets (tests shorten it). */
    static TextMatcher compile(
            String query, boolean matchCase, boolean wholeWord, boolean regex, long deadlineNanos) {
        int flags = matchCase ? 0 : Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
        Pattern pattern = null;
        try {
            if (regex) {
                // Compiled as typed first: the message of a bad one speaks of the user's text,
                // and one like `a)(b` does not become valid inside a group.
                pattern = Pattern.compile(query, flags);
                if (wholeWord) pattern = wholeWords(query, flags);
            } else if (!matchCase) pattern = Pattern.compile(query, flags | Pattern.LITERAL);
        } catch (StackOverflowError e) {
            throw new PatternSyntaxException("Nested too deeply", query, -1);
        }
        // An expression has the word edges in it; a text is checked match by match.
        return new TextMatcher(query, pattern, regex, wholeWord && !regex, deadlineNanos);
    }

    /**
     * {@code query} between two word edges. They are part of the expression so that it goes on to
     * another way to match when one splits a word: {@code get|getName} finds {@code getName}.
     */
    private static Pattern wholeWords(String query, int flags) {
        PatternSyntaxException failure = null;
        // A comment ({@code (?x)}) or a quote ({@code \Q}) left open would take in the
        // parenthesis that closes the group: end them first.
        for (String end : new String[] {"", "\n", "\\E"}) {
            try {
                return Pattern.compile(EDGE + "(?:" + query + end + ")" + EDGE, flags);
            } catch (PatternSyntaxException e) {
                failure = e;
            }
        }
        throw failure;
    }

    /**
     * Every match in {@code text}, keeping the first {@code keep}.
     *
     * @param checkCancelled called now and then; throws to stop
     * @throws TooSlowException if the text takes longer than an item gets
     */
    Matches find(String text, int keep, Runnable checkCancelled) {
        var found = new Collector(text, keep, MAX_COUNT);
        scan(found, deadlineNanos, checkCancelled);
        return new Matches(found.ranges, found.count);
    }

    /** The first match in {@code text} as {@code {start, end}}, or null. */
    int @Nullable [] first(String text, Runnable checkCancelled) {
        var found = new Collector(text, 1, 1);
        scan(found, Math.min(deadlineNanos, NAME_DEADLINE_NANOS), checkCancelled);
        return found.ranges.isEmpty() ? null : found.ranges.getFirst();
    }

    /**
     * The first match in each row that has one.
     *
     * @param rows the indexes of the first rows found
     * @param ranges the match in each of {@code rows}, as {@code {start, end}}
     * @param count the rows found, up to {@link #MAX_COUNT}
     * @param partial some rows were not searched: the time ended, or one was too much for the
     *     expression
     */
    record RowMatches(List<Integer> rows, List<int[]> ranges, int count, boolean partial) {}

    /** When a search of rows that starts now is to end: the time one item gets. */
    long deadline() {
        return System.nanoTime() + deadlineNanos;
    }

    /**
     * The rows of a table with a match, keeping the first {@code keep}. There may be hundreds of
     * thousands: they share the time up to {@code end}, a {@link #deadline}.
     */
    RowMatches rows(
            int size, IntFunction<String> textOf, int keep, long end, Runnable checkCancelled) {
        var rows = new ArrayList<Integer>();
        var ranges = new ArrayList<int[]>();
        int count = 0;
        boolean partial = false;
        for (int i = 0; i < size && count < MAX_COUNT; i++) {
            if ((i & 1023) == 0) checkCancelled.run();
            long left = end - System.nanoTime();
            if (left <= 0) {
                partial = true;
                break;
            }
            var found = new Collector(textOf.apply(i), 1, 1);
            try {
                scan(found, left, checkCancelled);
            } catch (TooSlowException e) {
                partial = true; // this row; if it took all the time, the next turn ends
                continue;
            }
            if (found.count == 0) continue;
            count++;
            if (rows.size() < keep) {
                rows.add(i);
                ranges.add(found.ranges.getFirst());
            }
        }
        return new RowMatches(rows, ranges, count, partial);
    }

    /** The matches taken so far in a text. */
    private final class Collector {
        final String text;
        final int keep;
        final int max;
        final List<int[]> ranges = new ArrayList<>();
        int count;

        Collector(String text, int keep, int max) {
            this.text = text;
            this.keep = keep;
            this.max = max;
        }

        /** Counts a match unless it splits a word and only whole ones are wanted. */
        boolean offer(int start, int end) {
            if (wholeWord && !isWhole(text, start, end)) return false;
            if (ranges.size() < keep) ranges.add(new int[] {start, end});
            count++;
            return true;
        }

        boolean done() {
            return count >= max;
        }
    }

    private void scan(Collector found, long budget, Runnable checkCancelled) {
        String text = found.text;
        if (pattern == null) {
            int at = text.indexOf(literal);
            while (at >= 0 && !found.done()) {
                boolean taken = found.offer(at, at + literal.length());
                // One that splits a word may overlap one that does not.
                at = text.indexOf(literal, taken ? at + literal.length() : at + 1);
            }
            return;
        }
        try {
            Matcher m = pattern.matcher(new Guarded(text, budget, checkCancelled));
            if (!byLine) {
                boolean more = m.find();
                while (more && !found.done()) {
                    more = found.offer(m.start(), m.end()) ? m.find() : m.find(m.start() + 1);
                }
                return;
            }
            // Line by line, in the line's own bounds: ^ and $ are its ends.
            for (int line = 0; line <= text.length() && !found.done(); ) {
                int feed = text.indexOf('\n', line);
                int next = feed < 0 ? text.length() + 1 : feed + 1;
                int end = feed < 0 ? text.length() : feed;
                if (end > line && text.charAt(end - 1) == '\r') end--;
                m.region(line, end);
                while (!found.done() && m.find()) {
                    if (m.end() > m.start()) found.offer(m.start(), m.end());
                }
                line = next;
            }
        } catch (StackOverflowError e) {
            throw new TooSlowException(e); // the engine recurses on some repetitions
        }
    }

    private static boolean isWhole(String text, int start, int end) {
        boolean cutBefore =
                start > 0 && isWord(text.codePointAt(start)) && isWord(text.codePointBefore(start));
        boolean cutAfter =
                end < text.length()
                        && isWord(text.codePointBefore(end))
                        && isWord(text.codePointAt(end));
        return !cutBefore && !cutAfter;
    }

    private static boolean isWord(int c) {
        return Character.isLetterOrDigit(c) || c == '_';
    }

    /** A text that stops being readable after a while, or once cancelled. */
    private static final class Guarded implements CharSequence {
        private final String text;
        private final long deadline;
        private final long budget;
        private final Runnable checkCancelled;
        private int reads;

        Guarded(String text, long budget, Runnable checkCancelled) {
            this.text = text;
            this.budget = budget;
            this.deadline = System.nanoTime() + budget;
            this.checkCancelled = checkCancelled;
        }

        @Override
        public char charAt(int index) {
            if (++reads % CHECK_EVERY == 0) {
                checkCancelled.run();
                if (System.nanoTime() - deadline > 0) {
                    throw new TooSlowException(new IllegalStateException("Over " + budget + " ns"));
                }
            }
            return text.charAt(index);
        }

        @Override
        public int length() {
            return text.length();
        }

        @Override
        public CharSequence subSequence(int start, int end) {
            return text.substring(start, end);
        }

        @Override
        public String toString() {
            return text;
        }
    }
}
