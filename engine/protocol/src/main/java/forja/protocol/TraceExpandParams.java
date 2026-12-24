package forja.protocol;

/**
 * Params of {@code trace/expand}: follow what a trace left out for lack of room.
 *
 * @param trace a trace that {@code trace/start} gave
 * @param nodeId the node to go on from; null for all those with something left out
 * @param more how many functions more the graph may have; the engine's choice if null
 */
public record TraceExpandParams(int trace, String nodeId, Integer more) {}
