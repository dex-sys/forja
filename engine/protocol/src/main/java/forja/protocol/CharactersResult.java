package forja.protocol;

import java.util.List;

/** Result of {@code text/characters}: one name per code point asked, in the same order. */
public record CharactersResult(List<CharacterName> characters) {}
