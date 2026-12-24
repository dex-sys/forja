package forja.adapter;

import java.io.StringReader;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;
import org.jetbrains.annotations.Nullable;

/**
 * Reads the strings of a {@code res/values} XML as jadx writes it (S2-11). The APK is hostile: no
 * DTD and no external entity is read.
 */
final class ValuesXml {

    static final String STRING = "string";
    static final String PLURAL = "plural";
    static final String ARRAY = "array";

    /** One row; {@code resource} is the name of the resource, without quantity or index. */
    interface Sink {
        void row(String resource, String name, String value, boolean cut, String kind, int line);
    }

    private static final XMLInputFactory FACTORY = factory();

    private ValuesXml() {}

    private static XMLInputFactory factory() {
        XMLInputFactory f = XMLInputFactory.newFactory();
        f.setProperty(XMLInputFactory.SUPPORT_DTD, false);
        f.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
        // Java counts each &lt; as an entity and stops at 100,000. Without a DTD there are no
        // others,
        // and none of these grows: no limit.
        f.setProperty("jdk.xml.maxGeneralEntitySizeLimit", "0");
        f.setProperty("jdk.xml.totalEntitySizeLimit", "0");
        return f;
    }

    /**
     * Reads the strings, plurals and arrays of {@code xml}, values cut at {@code maxValue}
     * characters.
     *
     * @return whether it was read whole: what comes before a mistake is kept
     */
    static boolean read(String xml, int maxValue, Sink sink, Runnable checkCancelled) {
        try {
            XMLStreamReader in = FACTORY.createXMLStreamReader(new StringReader(legal(xml)));
            var value = new StringBuilder();
            String group = null; // the plurals or array open
            String kind = null;
            String resource = null;
            String name = null; // of the value open, null outside one
            int line = 0;
            int depth = 0; // of the markup inside a value
            int items = 0;
            boolean cut = false;
            int events = 0;
            while (in.hasNext()) {
                if ((events++ & 1023) == 0) checkCancelled.run();
                int event = in.next();
                if (event == XMLStreamConstants.START_ELEMENT) {
                    String tag = in.getLocalName();
                    if (name != null) {
                        depth++;
                        cut = cut || append(value, startTag(in), maxValue);
                        continue;
                    }
                    String named = in.getAttributeValue(null, "name");
                    if (group != null && tag.equals("item")) {
                        String quantity = in.getAttributeValue(null, "quantity");
                        resource = group;
                        name = group + "[" + (quantity != null ? quantity : items) + "]";
                        items++;
                    } else if (tag.equals("string") && named != null) {
                        resource = named;
                        name = named;
                        kind = STRING;
                    } else if (named != null && (tag.equals("plurals") || tag.endsWith("array"))) {
                        group = named;
                        kind = tag.equals("plurals") ? PLURAL : ARRAY;
                        items = 0;
                        continue;
                    } else {
                        continue;
                    }
                    value.setLength(0);
                    cut = false;
                    line = in.getLocation().getLineNumber();
                } else if (event == XMLStreamConstants.END_ELEMENT) {
                    if (name == null) {
                        group = null;
                    } else if (depth > 0) {
                        depth--;
                        cut = cut || append(value, "</" + in.getLocalName() + ">", maxValue);
                    } else {
                        sink.row(resource, name, value.toString(), cut, kind, line);
                        name = null;
                    }
                } else if (name != null
                        && (event == XMLStreamConstants.CHARACTERS
                                || event == XMLStreamConstants.CDATA
                                || event == XMLStreamConstants.SPACE)) {
                    cut = cut || append(value, in.getText(), maxValue);
                }
            }
            return true;
        } catch (XMLStreamException e) {
            return false;
        }
    }

    private static String startTag(XMLStreamReader in) {
        var tag = new StringBuilder("<").append(in.getLocalName());
        for (int i = 0; i < in.getAttributeCount(); i++) {
            tag.append(' ').append(in.getAttributeLocalName(i));
            tag.append("=\"").append(in.getAttributeValue(i)).append('"');
        }
        return tag.append('>').toString();
    }

    /**
     * Appends what fits, never half a surrogate pair; true if something did not, and nothing more
     * is appended: the text comes in several pieces.
     */
    private static boolean append(StringBuilder to, String text, int max) {
        int room = max - to.length();
        if (text.length() <= room) {
            to.append(text);
            return false;
        }
        if (room > 0 && Character.isHighSurrogate(text.charAt(room - 1))) room--;
        if (room > 0) to.append(text, 0, room);
        return true;
    }

    /**
     * jadx writes some characters XML does not allow (U+FFFF) as they are, and one would lose the
     * whole file: they go in as the {@code \\uXXXX} jadx writes for others. Lines do not move.
     */
    private static String legal(String xml) {
        @Nullable StringBuilder out = null;
        int copied = 0;
        for (int i = 0; i < xml.length(); i++) {
            char c = xml.charAt(i);
            if (c >= 0x20 && c < 0xD800 || c == '\n' || c == '\t' || c == '\r') continue;
            if (Character.isHighSurrogate(c)
                    && i + 1 < xml.length()
                    && Character.isLowSurrogate(xml.charAt(i + 1))) {
                i++;
                continue;
            }
            if (c >= 0xE000 && c <= 0xFFFD) continue;
            if (out == null) out = new StringBuilder(xml.length() + 16);
            out.append(xml, copied, i).append(String.format("\\u%04x", (int) c));
            copied = i + 1;
        }
        return out == null ? xml : out.append(xml.substring(copied)).toString();
    }
}
