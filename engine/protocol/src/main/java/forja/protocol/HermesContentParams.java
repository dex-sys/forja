package forja.protocol;

/**
 * Params of {@code hermes/content} (S3-14).
 *
 * @param nodeId a Hermes bytecode file of the resources
 * @param from the first function and the first string wanted: a long file comes a slice at a time
 */
public record HermesContentParams(String nodeId, int from) {}
