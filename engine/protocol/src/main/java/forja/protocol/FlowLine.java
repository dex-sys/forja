package forja.protocol;

/**
 * A line of a block.
 *
 * @param view which code it is of, {@link TracePlaceResult#JAVA} or {@link TracePlaceResult#SMALI}:
 *     a block with no Java of its own shows its smali
 * @param start the position of {@code text} in the class's code of that view ({@code class/code} or
 *     {@code class/smali})
 * @param text without indentation nor line end
 */
public record FlowLine(String view, int start, String text) {}
