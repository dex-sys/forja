package forja.protocol;

/**
 * Params of {@code note/anchor}: what a note written on the line of {@code position} is tied to.
 *
 * @param view {@link TracePlaceResult#JAVA} or {@link TracePlaceResult#SMALI}
 * @param position in the code of the top-level class of {@code classId} in that view
 */
public record NoteAnchorParams(String classId, String view, int position) {}
