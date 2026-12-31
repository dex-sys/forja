package forja.protocol;

import java.util.List;

/**
 * A process of the app that is not its main one (#260).
 *
 * @param name as the system names it: {@code com.a:sync}, or one of its own
 * @param classes the original names of the components that run in it
 */
public record SummaryProcess(String name, List<String> classes) {}
