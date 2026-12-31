package forja.protocol;

import java.util.List;

/**
 * The files of the APK that could not be read and have code, or may have it (#240): it is not in
 * the project.
 *
 * @param count how many
 * @param names the first of them, as the APK names them
 */
public record LeftOutCode(int count, List<String> names) {}
