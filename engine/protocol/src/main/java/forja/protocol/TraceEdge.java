package forja.protocol;

import java.util.List;

/**
 * A way the value goes from one function to another (S3-16).
 *
 * @param from its index in the nodes of the answer
 * @param to likewise
 * @param way {@code argument}, {@code return} or {@code field}
 * @param arg which argument, from 1; 0 is the object the function is called on, -1 no argument
 * @param field for {@code field}, its name
 * @param certain the bytecode says so; if not, it may go this way
 * @param ahead found following where the value goes
 * @param behind found following where it comes from
 * @param places where it happens, some of them if there are many
 */
public record TraceEdge(
        int from,
        int to,
        String way,
        int arg,
        String field,
        boolean certain,
        boolean ahead,
        boolean behind,
        List<TracePoint> places) {

    public static final String ARGUMENT = "argument";
    public static final String RETURN = "return";
    public static final String FIELD = "field";
}
