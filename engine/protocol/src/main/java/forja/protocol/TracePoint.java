package forja.protocol;

/**
 * A place in the bytecode, to ask {@code trace/place} for.
 *
 * @param offset the address of an instruction, or {@code -1 - n} for the parameter {@code n}
 */
public record TracePoint(String methodId, int offset) {}
