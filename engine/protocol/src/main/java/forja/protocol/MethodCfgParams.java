package forja.protocol;

/**
 * Params of {@code method/cfg}: the flow graph of a method.
 *
 * @param view which code the lines of the blocks are asked in: {@link TracePlaceResult#JAVA} or
 *     {@link TracePlaceResult#SMALI}
 */
public record MethodCfgParams(String methodId, String view) {}
