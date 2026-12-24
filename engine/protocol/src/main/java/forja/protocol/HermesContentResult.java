package forja.protocol;

import java.util.List;

/**
 * A slice of a Hermes bytecode file (S3-14). Rows are arrays, not objects, to keep the JSON small.
 *
 * @param version of the bytecode
 * @param functionCount the functions the file has
 * @param stringCount the strings it has
 * @param functionRows the functions of all the slices together: at most 200,000
 * @param stringRows as {@code functionRows}
 * @param functions {@code [name, params, size, offset]}: the name {@code ""} if anonymous, the
 *     params without {@code this}; -1 in the three numbers if not read
 * @param strings {@code [text, identifier]}
 * @param cut whether rows were left out or a text was shortened
 */
public record HermesContentResult(
        int version,
        int functionCount,
        int stringCount,
        int functionRows,
        int stringRows,
        List<List<Object>> functions,
        List<List<Object>> strings,
        boolean cut) {}
