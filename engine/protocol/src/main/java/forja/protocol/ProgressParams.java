package forja.protocol;

/**
 * Parameters of {@code $/progress}.
 *
 * @param token the {@code progressToken} the app sent with the request
 * @param value the progress
 */
public record ProgressParams(String token, WorkDoneProgress value) {}
