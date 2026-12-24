package forja.protocol;

/**
 * A place in the bytecode, to ask {@code trace/place} for.
 *
 * @param offset the address of an instruction, {@code -1 - n} for the parameter {@code n}, or
 *     {@link #DECLARATION}
 */
public record TracePoint(String methodId, int offset) {

    /** Where the method is declared. */
    public static final int DECLARATION = Integer.MIN_VALUE;
}
