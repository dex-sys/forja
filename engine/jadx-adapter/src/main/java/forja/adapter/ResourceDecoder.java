package forja.adapter;

import jadx.api.ICodeInfo;
import jadx.api.ICodeWriter;
import jadx.api.JadxArgs;
import jadx.api.JadxDecompiler;
import jadx.api.ResourceFile;
import jadx.api.ResourcesLoader;
import jadx.api.impl.AnnotatedCodeWriter;
import jadx.core.dex.nodes.RootNode;
import jadx.core.utils.exceptions.JadxException;
import jadx.core.xmlgen.BinaryXMLParser;
import jadx.core.xmlgen.BinaryXMLStrings;
import jadx.core.xmlgen.ResContainer;
import jadx.core.xmlgen.ResTableBinaryParser;
import jadx.core.xmlgen.ResXmlGen;
import jadx.core.xmlgen.ResourceStorage;
import jadx.core.xmlgen.XmlGenUtils;
import jadx.core.xmlgen.entry.ResourceEntry;
import jadx.core.xmlgen.entry.ValuesParser;
import java.io.IOException;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.jetbrains.annotations.Nullable;

/**
 * Has jadx write the text of the binary resources, and stops it past a limit (RNF-18). A binary
 * file names a string by its place in a pool, as many times as it likes, and the text has it whole
 * each time: the size in the APK says nothing of the text's, which has to be watched as it grows.
 */
final class ResourceDecoder {

    /** The text goes past the limit. */
    static final class TooLargeException extends RuntimeException {
        private static final long serialVersionUID = 1L;

        TooLargeException() {
            super("The text is too large", null, false, false);
        }
    }

    /** The most characters of a table's text: a part of the memory, and never more than this. */
    private static final long MAX_TABLE = 64L << 20;

    /** What the thread may still write; null when it is not decoding a resource. */
    private static final ThreadLocal<@Nullable Budget> BUDGET = new ThreadLocal<>();

    /** The characters that may still be written. */
    static final class Budget {
        private long left;

        Budget(long left) {
            this.left = left;
        }

        void take(long chars) {
            left -= chars;
            if (left < 0) throw new TooLargeException();
        }
    }

    private final JadxDecompiler jadx;

    ResourceDecoder(JadxDecompiler jadx) {
        this.jadx = jadx;
    }

    /** To be called before loading: the writers jadx makes are ours while a resource is decoded. */
    static void install(JadxArgs args) {
        args.setCodeWriterProvider(a -> {
            Budget budget = BUDGET.get();
            return budget == null ? new AnnotatedCodeWriter(a) : new Writer(a, budget);
        });
    }

    /** For all the tables of a project: an APK can have many. */
    static Budget forTables() {
        return new Budget(Math.min(MAX_TABLE, Runtime.getRuntime().maxMemory() / 16));
    }

    /**
     * An XML file's text.
     *
     * @throws TooLargeException if it goes past {@code limit} characters
     */
    ResContainer xml(ResourceFile file, long limit) {
        var budget = new Budget(limit);
        // A new one each time: jadx's own goes on wrong after a file cut short.
        ICodeInfo text =
                within(
                        budget,
                        () -> decode(file, (size, in) -> new Xml(jadx.getRoot(), limit).parse(in)));
        // jadx's own way says in the text what failed.
        if (text == null) return within(budget, file::loadContent);
        return ResContainer.textResource(file.getDeobfName(), text);
    }

    /**
     * The table and the {@code res/values} files jadx makes from it.
     *
     * @throws TooLargeException if their text goes past the {@code budget}
     */
    ResContainer table(ResourceFile file, Budget budget) {
        // Only the binary one shares its strings: an app bundle's has each where it is used.
        if (!file.getOriginalName().endsWith(".arsc")) return file.loadContent();
        Table table =
                decode(
                        file,
                        (size, in) -> {
                            var parser = new Table(jadx.getRoot(), budget.left);
                            parser.setBaseFileName(file.getDeobfName());
                            parser.decode(in);
                            return parser;
                        });
        if (table == null) throw new IllegalStateException("The table is damaged");
        return within(budget, () -> files(file, table.getResStorage(), table.getStrings(), budget));
    }

    /** As jadx's {@code ResTableBinaryParser.decodeFiles}, with the values counted. */
    private ResContainer files(
            ResourceFile file, ResourceStorage storage, BinaryXMLStrings strings, Budget budget) {
        for (ResourceEntry e : storage.getResources()) {
            int items = e.getNamedValues() == null ? 0 : e.getNamedValues().size();
            budget.take(
                    e.getKeyName().length() + (2L + 2L * items) * (e.getTypeName().length() + 16));
        }
        var root = jadx.getRoot();
        var values = new Values(strings, storage.getResourcesNames(), budget);
        ICodeInfo dump = XmlGenUtils.makeXmlDump(root.makeCodeWriter(), storage);
        var files =
                new ResXmlGen(storage, values, root.initManifestAttributes())
                        .makeResourcesXml(root.getArgs());
        return ResContainer.resourceTable(file.getDeobfName(), files, dump);
    }

    private static <T> T within(Budget budget, Supplier<T> decoding) {
        BUDGET.set(budget);
        try {
            return decoding.get();
        } finally {
            BUDGET.remove();
        }
    }

    /** Null if jadx could not. */
    private static <T> @Nullable T decode(
            ResourceFile file, ResourcesLoader.ResourceDecoder<T> decoder) {
        try {
            return ResourcesLoader.decodeStream(file, decoder);
        } catch (JadxException e) {
            if (e.getCause() instanceof TooLargeException tooLarge) throw tooLarge;
            return null;
        }
    }

    /** jadx's parser of XML, its strings counted as they are read. */
    private static final class Xml extends BinaryXMLParser {
        private final long limit;

        Xml(RootNode root, long limit) {
            super(root);
            this.limit = limit;
        }

        @Override
        protected BinaryXMLStrings parseStringPoolNoSize(long start, long end) throws IOException {
            return new Strings(super.parseStringPoolNoSize(start, end), new Budget(limit));
        }
    }

    /** jadx's parser of tables, the strings of its pools counted as they are read. */
    private static final class Table extends ResTableBinaryParser {
        private final Budget budget;

        Table(RootNode root, long limit) {
            super(root);
            this.budget = new Budget(limit);
        }

        @Override
        protected BinaryXMLStrings parseStringPoolNoSize(long start, long end) throws IOException {
            return new Strings(super.parseStringPoolNoSize(start, end), budget);
        }
    }

    /**
     * A pool of strings. jadx keeps a copy of each it is asked for, and many places of a pool can
     * be the same long string.
     */
    private static final class Strings extends BinaryXMLStrings {
        private final BinaryXMLStrings pool;
        private final Budget budget;
        private final Set<Integer> read = new HashSet<>();

        Strings(BinaryXMLStrings pool, Budget budget) {
            this.pool = pool;
            this.budget = budget;
        }

        @Override
        public String get(int id) {
            String s = pool.get(id);
            if (read.add(id)) budget.take(s.length());
            return s;
        }

        @Override
        public void put(int id, String content) {
            pool.put(id, content);
        }

        @Override
        public int size() {
            return pool.size();
        }
    }

    /** jadx's writer, counting what it writes. */
    private static final class Writer extends AnnotatedCodeWriter {
        private final Budget budget;

        Writer(JadxArgs args, Budget budget) {
            super(args);
            this.budget = budget;
        }

        @Override
        public AnnotatedCodeWriter add(String str) {
            // Null while the constructor above runs.
            if (budget != null) budget.take(str.length());
            return super.add(str);
        }

        @Override
        public AnnotatedCodeWriter add(char c) {
            budget.take(1);
            return super.add(c);
        }

        @Override
        public AnnotatedCodeWriter addMultiLine(String str) {
            budget.take(str.length());
            return super.addMultiLine(str);
        }

        @Override
        public ICodeWriter add(ICodeWriter cw) {
            budget.take(cw.getLength());
            return super.add(cw);
        }

        @Override
        protected AnnotatedCodeWriter addLineIndent() {
            budget.take(1L + indentStr.length());
            return super.addLineIndent();
        }
    }

    /** The values of a table, counted as they are written: the writer of those files is jadx's. */
    private static final class Values extends ValuesParser {
        private final Budget budget;

        Values(BinaryXMLStrings strings, Map<Integer, String> names, Budget budget) {
            super(strings, names);
            this.budget = budget;
        }

        @Override
        public @Nullable String decodeValue(int dataType, int data) {
            return counted(super.decodeValue(dataType, data));
        }

        @Override
        public String decodeNameRef(int nameRef) {
            return counted(super.decodeNameRef(nameRef));
        }

        private @Nullable String counted(@Nullable String s) {
            if (s == null) return null;
            budget.take(s.length());
            int escaped = 0;
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c < ' ' || c == '&' || c == '<' || c == '>' || c == '"' || c == '\'') escaped++;
            }
            budget.take(5L * escaped); // up to six characters each: &quot;
            return s;
        }
    }
}
