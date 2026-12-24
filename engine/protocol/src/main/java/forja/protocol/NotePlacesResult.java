package forja.protocol;

import java.util.List;

/**
 * Answer of {@code note/places}: one per anchor, in order; null for one that is not of this
 * top-level class, or that the APK does not have.
 */
public record NotePlacesResult(List<NotePlace> places) {}
