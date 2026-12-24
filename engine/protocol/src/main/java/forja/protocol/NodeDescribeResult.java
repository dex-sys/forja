package forja.protocol;

import java.util.List;

/** Answer of {@code node/describe}: one per id, in order; null for one the APK does not have. */
public record NodeDescribeResult(List<NodeDescription> nodes) {}
