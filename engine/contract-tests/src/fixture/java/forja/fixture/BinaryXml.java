package forja.fixture;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.SAXException;

/**
 * Compiles a small XML file to Android's binary XML, so that the fixture APK holds what a real one
 * does without aapt2. Only what the fixtures use: elements and string attributes, at most in the
 * android namespace.
 */
public final class BinaryXml {
    private static final String ANDROID = "http://schemas.android.com/apk/res/android";

    /** The framework's ids of the attributes the fixtures name. */
    private static final Map<String, Integer> IDS =
            Map.ofEntries(
                    Map.entry("name", 0x01010003),
                    Map.entry("permission", 0x01010006),
                    Map.entry("debuggable", 0x0101000f),
                    Map.entry("exported", 0x01010010),
                    Map.entry("orientation", 0x010100c4),
                    Map.entry("text", 0x0101014f),
                    Map.entry("targetActivity", 0x01010202),
                    Map.entry("minSdkVersion", 0x0101020c),
                    Map.entry("versionCode", 0x0101021b),
                    Map.entry("versionName", 0x0101021c),
                    Map.entry("targetSdkVersion", 0x01010270),
                    Map.entry("maxSdkVersion", 0x01010271),
                    Map.entry("allowBackup", 0x01010280),
                    Map.entry("usesCleartextTraffic", 0x010104ec));

    private static final int NONE = -1;

    private final List<String> strings = new ArrayList<>();
    private final ByteArrayOutputStream nodes = new ByteArrayOutputStream();

    private BinaryXml() {}

    public static byte[] compile(Path xml)
            throws IOException, ParserConfigurationException, SAXException {
        var factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(true);
        Element root = factory.newDocumentBuilder().parse(xml.toFile()).getDocumentElement();
        var out = new BinaryXml();
        // The resource map names the first strings of the pool: the attributes' names go first.
        out.collectIds(root);
        int mapped = out.strings.size();
        int prefix = out.string("android");
        int uri = out.string(ANDROID);
        out.node(0x0100, prefix, uri);
        out.element(root);
        out.node(0x0101, prefix, uri);
        return out.assemble(mapped);
    }

    private void collectIds(Element element) {
        var attributes = element.getAttributes();
        for (int i = 0; i < attributes.getLength(); i++) {
            var a = attributes.item(i);
            if (ANDROID.equals(a.getNamespaceURI())) string(a.getLocalName());
        }
        for (Node n = element.getFirstChild(); n != null; n = n.getNextSibling()) {
            if (n instanceof Element child) collectIds(child);
        }
    }

    private int string(String s) {
        int at = strings.indexOf(s);
        if (at >= 0) return at;
        strings.add(s);
        return strings.size() - 1;
    }

    private void node(int type, int... body) {
        ByteBuffer b = buffer(16 + 4 * body.length);
        // Header, line number and comment.
        b.putShort((short) type).putShort((short) 16).putInt(b.capacity()).putInt(1).putInt(NONE);
        for (int v : body) b.putInt(v);
        nodes.writeBytes(b.array());
    }

    private void element(Element element) {
        var all = element.getAttributes();
        var attributes = new ArrayList<Node>();
        for (int i = 0; i < all.getLength(); i++) {
            Node a = all.item(i);
            if (!a.getNodeName().startsWith("xmlns")) attributes.add(a);
        }
        int name = string(element.getTagName());
        ByteBuffer b = buffer(36 + 20 * attributes.size());
        b.putShort((short) 0x0102).putShort((short) 16).putInt(b.capacity()).putInt(1).putInt(NONE);
        b.putInt(NONE).putInt(name);
        // Where the attributes start, the size of each, how many; no id, class or style.
        b.putShort((short) 20).putShort((short) 20).putShort((short) attributes.size());
        b.putShort((short) 0).putShort((short) 0).putShort((short) 0);
        for (Node a : attributes) {
            boolean android = ANDROID.equals(a.getNamespaceURI());
            int value = string(a.getNodeValue());
            b.putInt(android ? string(ANDROID) : NONE);
            b.putInt(string(android ? a.getLocalName() : a.getNodeName()));
            // The raw value, then the typed one: a string.
            b.putInt(value).putShort((short) 8).put((byte) 0).put((byte) 3).putInt(value);
        }
        nodes.writeBytes(b.array());
        for (Node n = element.getFirstChild(); n != null; n = n.getNextSibling()) {
            if (n instanceof Element child) element(child);
        }
        node(0x0103, NONE, name);
    }

    private byte[] assemble(int mapped) {
        var data = new ByteArrayOutputStream();
        var offsets = new ArrayList<Integer>();
        for (String s : strings) {
            offsets.add(data.size());
            ByteBuffer b = buffer(4 + 2 * s.length());
            b.putShort((short) s.length()).put(s.getBytes(StandardCharsets.UTF_16LE));
            data.writeBytes(b.array());
        }
        while (data.size() % 4 != 0) data.write(0);
        int start = 28 + 4 * strings.size();
        ByteBuffer pool = buffer(start + data.size());
        pool.putShort((short) 0x0001).putShort((short) 28).putInt(pool.capacity());
        pool.putInt(strings.size()).putInt(0).putInt(0).putInt(start).putInt(0);
        offsets.forEach(pool::putInt);
        pool.put(data.toByteArray());
        ByteBuffer map = buffer(8 + 4 * mapped);
        map.putShort((short) 0x0180).putShort((short) 8).putInt(map.capacity());
        for (int i = 0; i < mapped; i++) map.putInt(IDS.get(strings.get(i)));
        ByteBuffer file = buffer(8 + pool.capacity() + map.capacity() + nodes.size());
        file.putShort((short) 0x0003).putShort((short) 8).putInt(file.capacity());
        file.put(pool.array()).put(map.array()).put(nodes.toByteArray());
        return file.array();
    }

    private static ByteBuffer buffer(int size) {
        return ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
    }
}
