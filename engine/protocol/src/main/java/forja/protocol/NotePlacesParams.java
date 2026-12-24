package forja.protocol;

import java.util.List;

/** Params of {@code note/places}: where the code of a class shows each of some anchors. */
public record NotePlacesParams(String classId, String view, List<NoteAnchor> anchors) {}
