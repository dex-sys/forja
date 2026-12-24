package forja.protocol;

/**
 * Where the code shows an anchor: the first character of its line that is not a space. {@code
 * exact} is false when this view does not write it and the place is the nearest one it has.
 */
public record NotePlace(int start, boolean exact) {}
