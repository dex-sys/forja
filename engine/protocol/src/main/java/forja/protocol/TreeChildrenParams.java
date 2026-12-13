package forja.protocol;

/** Params of {@code tree/children}; a {@code null} id asks for the roots. */
public record TreeChildrenParams(String nodeId) {}
