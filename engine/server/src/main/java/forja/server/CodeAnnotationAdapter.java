package forja.server;

import com.google.gson.TypeAdapter;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonWriter;
import forja.protocol.CodeAnnotation;
import java.io.IOException;

/**
 * Writes a {@link CodeAnnotation} as the tuple {@code [start, end, kind, nodeId, declaration]}: a
 * big class has thousands of them, and field names would double the size of the response.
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
        out.endArray();
    }

    @Override
    public CodeAnnotation read(JsonReader in) throws IOException {
        in.beginArray();
        var a =
                new CodeAnnotation(
                        in.nextInt(),
                        in.nextInt(),
                        in.nextString(),
                        in.nextString(),
                        in.nextBoolean());
        in.endArray();
        return a;
    }
}
