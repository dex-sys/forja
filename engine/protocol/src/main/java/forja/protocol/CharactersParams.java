package forja.protocol;

import java.util.List;

/** Parameters of {@code text/characters}: 1 to 64 Unicode code points. */
public record CharactersParams(List<Integer> codePoints) {}
