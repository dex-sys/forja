package forja.protocol;

import java.util.List;

/**
 * Answer of {@code node/rename}.
 *
 * @param name the name the symbol has now; empty if it is not known
 * @param refused why nothing changed; null when done
 * @param changed the top-level classes whose code has to be read again
 * @param family the other methods renamed with it (it overrides them, or they override it)
 */
public record NodeRenameResult(
        String name, RenameRefusal refused, List<String> changed, List<String> family) {}
