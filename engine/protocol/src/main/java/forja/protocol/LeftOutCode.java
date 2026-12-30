package forja.protocol;

import java.util.List;

/**
 * The DEX files of the APK that could not be read (#240): their code is not in the project.
 *
 * @param count how many
 * @param names the first of them, as the APK names them
 */
public record LeftOutCode(int count, List<String> names) {}
