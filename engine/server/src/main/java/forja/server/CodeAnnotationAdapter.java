package forja.server;

import com.google.gson.TypeAdapter;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonWriter;
import forja.protocol.CodeAnnotation;
import java.io.IOException;

/**
 * Writes a {@link CodeAnnotation} as the tuple {@code [start, end, kind, nodeId, declaration]} (and
 * the {@code renameId}, if any): a big class has thousands of them, and field names would double
 * the size of the response.
 */
final class CodeAnnotationAdapter extends TypeAdapter<CodeAnnotation> {

    @Override
    public void write(JsonWriter out, CodeAnnotation a) throws IOException {
        if (a == null) {
            out.nullValue();
            return;
        }
        out.beginArray();
        out.value(a.start()).value(a.end()).value(a.kind()).value(a.nodeId());
        out.value(a.declaration());
        if (a.renameId() != null) out.value(a.renameId());
        out.endArray();
    }

    @Override
    public CodeAnnotation read(JsonReader in) throws IOException {
        in.beginArray();
        int start = in.nextInt();
        int end = in.nextInt();
        String kind = in.nextString();
        String nodeId = in.nextString();
        boolean declaration = in.nextBoolean();
        var a =
                new CodeAnnotation(
                        start,
                        end,
                        kind,
                        nodeId,
                        declaration,
                        in.hasNext() ? in.nextString() : null);
        in.endArray();
        return a;
    }
}
