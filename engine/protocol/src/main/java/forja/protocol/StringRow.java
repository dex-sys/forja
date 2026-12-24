package forja.protocol;

/**
 * A string of a language, a quantity of a plural or an item of an array.
 *
 * @param name {@code app_name}, {@code days[one]} or {@code week[0]}
 * @param value as the XML holds it, its entities read: Android's own escapes stay
 * @param kind {@code string}, {@code plural} or {@code array}
 * @param line its line (from 1) in the text {@code resource/content} serves for {@code file}
 * @param file the node id of that file
 * @param field the node id of its field in an {@code R} class of the APK; {@code null} without one
 * @param cut whether the value was cut at 10,000 characters; {@code null} when not
 */
public record StringRow(
        String name, String value, String kind, int line, String file, String field, Boolean cut) {}
