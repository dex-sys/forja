package forja.protocol;

import java.util.List;

/** Params of {@code node/describe}: the names of some classes, methods and fields. */
public record NodeDescribeParams(List<String> ids) {}
