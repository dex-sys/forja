package forja.protocol;

import java.util.List;

/**
 * What {@code renames/check} says of a name.
 *
 * @param node the id Forja has for the symbol: as asked, but a parameter given as a variable
 * @param family the other methods that would be renamed with it
 * @param reason why it cannot be given, as in RenameRefusal; null if it can
 */
public record RenameCheck(String node, List<String> family, String reason) {}
