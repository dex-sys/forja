package forja.protocol;

import java.util.List;

/**
 * A slice of the strings of one language (S2-11).
 *
 * @param locales every language with strings, the default first, with how many rows each has
 * @param strings the rows from the one asked for; at most 5,000
 * @param total how many rows of this language there are to ask for
 * @param left how many more it has that the limits left out
 * @param unread how many of its files could not be read whole
 */
public record ResourceStringsResult(
        List<StringLocale> locales, List<StringRow> strings, int total, int left, int unread) {}
