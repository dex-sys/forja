package forja.protocol;

/**
 * A range of a name or a line, as UTF-16 offsets: {@code start} included, {@code end} excluded.
 *
 * @param start first offset
 * @param end offset after the last one; equal to {@code start} for an empty range
 */
public record Range(int start, int end) {}
