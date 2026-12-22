package forja.protocol;

/**
 * The Unicode name of a character (S2-21).
 *
 * @param name as Unicode names it, {@code CYRILLIC CAPITAL LETTER A}; {@code UNASSIGNED} if the
 *     code point names no character
 */
public record CharacterName(int codePoint, String name) {}
