package forja.adapter;

import jadx.api.ICodeInfo;
import jadx.api.ICodeWriter;
import jadx.api.JadxArgs;
import jadx.api.JadxDecompiler;
import jadx.api.ResourceFile;
import jadx.api.ResourcesLoader;
import jadx.api.impl.AnnotatedCodeWriter;
import jadx.api.impl.SimpleCodeInfo;
import jadx.api.plugins.resources.IResTableParserProvider;
import jadx.core.dex.nodes.RootNode;
import jadx.core.utils.exceptions.JadxException;
import jadx.core.xmlgen.BinaryXMLParser;
import jadx.core.xmlgen.BinaryXMLStrings;
import jadx.core.xmlgen.IResTableParser;
import jadx.core.xmlgen.ResContainer;
import jadx.core.xmlgen.ResTableBinaryParser;
import jadx.core.xmlgen.ResXmlGen;
import jadx.core.xmlgen.ResourceStorage;
import jadx.core.xmlgen.XmlGenUtils;
import jadx.core.xmlgen.entry.ResourceEntry;
import jadx.core.xmlgen.entry.ValuesParser;
import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Has jadx write the text of the binary resources, and stops it past a limit (RNF-18). A binary
 * file names a string by its place in a pool, as many times as it likes, and the text has it whole
 * each time: the size in the APK says nothing of the text's, which has to be watched as it grows.
 */
final class ResourceDecoder {
    private static final Logger log = LoggerFactory.getLogger(ResourceDecoder.class);

    /** In place of the text of an XML that could not be read. */
    static final String DAMAGED = "Forja cannot read this file: it is damaged.";

    /** The text goes past the limit. */
    static final class TooLargeException extends RuntimeException {
        private static final long serialVersionUID = 1L;

        TooLargeException() {
            super("The text is too large", null, false, false);
        }
    }

    /** The most characters of a table's text: a part of the memory, and never more than this. */
    private static final long MAX_TABLE = 64L << 20;

    /**
     * The most characters of the name of a type or a resource. jadx compares, joins and hashes it
     * once for each value of the table, so a long one takes hours though it is there only once.
     */
    private static final int MAX_NAME = 4_096;

    /** The most values of a table, whatever they are; each takes some 100 bytes. */
    private static final long MAX_VALUES = Runtime.getRuntime().maxMemory() / 512;

    /** What the thread may still write; null when it is not decoding a resource. */
    private static final ThreadLocal<@Nullable Budget> BUDGET = new ThreadLocal<>();

    /** The most characters of the code of a class: a string is written each time it is used. */
    private static final long MAX_CODE =
            Math.min(16_000_000, Runtime.getRuntime().maxMemory() / 64);

    /** How long an XML may take: some small ones are slower the more there is (#240). */
    private static final Duration MAX_TIME = Duration.ofSeconds(15);

    /** The characters that may still be written, and until when. */
    static final class Budget {
        private long left;
        private long end = Long.MAX_VALUE;
        private int turns;

        /** Called once jadx has its stream, and before it reads from it. */
        private @Nullable Runnable begin;

        Budget(long left) {
            this.left = left;
        }

        void take(long chars) {
            left -= chars;
            if (left < 0) throw new TooLargeException();
            if (end != Long.MAX_VALUE && (++turns & 0xff) == 0 && System.nanoTime() - end > 0) {
                throw new TooLargeException();
            }
        }
    }

    /** The code of a class, as {@code writing} has jadx write it; null if it goes past a limit. */
    static @Nullable ICodeInfo code(Supplier<ICodeInfo> writing) {
        // Within another: what jadx writes for a resource is counted there.
        if (BUDGET.get() != null) return writing.get();
        var budget = new Budget(MAX_CODE);
        try {
            ICodeInfo code = within(budget, writing);
            // jadx takes it for an error of its own, and gives its trace for the code.
            return budget.left < 0 ? null : code;
        } catch (TooLargeException e) {
            return null;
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
            if (budget == null) return new AnnotatedCodeWriter(a);
            Runnable begin = budget.begin;
            budget.begin = null;
            if (begin != null) begin.run();
            return new Writer(a, budget);
        });
    }

    /**
     * To be called before loading: jadx reads the table then too, for the names of the constants,
     * and joins the name of the type to each. With a table past the limit it goes on without them.
     */
    static void limitLoading(JadxDecompiler jadx) {
        providers(jadx.getResourcesLoader()).add(0, new Loading());
    }

    /** The first that takes a file reads it, and jadx's, which takes them all, is put first. */
    @SuppressWarnings("unchecked")
    private static List<IResTableParserProvider> providers(ResourcesLoader loader) {
        try {
            var field = ResourcesLoader.class.getDeclaredField("resTableParserProviders");
            field.setAccessible(true);
            return (List<IResTableParserProvider>) field.get(loader);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("This jadx keeps its table parsers elsewhere", e);
        }
    }

    /** For all the tables of a project: an APK can have many. */
    static Budget forTables() {
        return new Budget(tableLimit());
    }

    private static long tableLimit() {
        return Math.min(MAX_TABLE, Runtime.getRuntime().maxMemory() / 16);
    }

    /**
     * An XML file's text.
     *
     * @throws TooLargeException if it goes past {@code limit} characters
     */
    ResContainer xml(ResourceFile file, long limit) {
        var budget = new Budget(limit);
        budget.end = System.nanoTime() + MAX_TIME.toNanos();
        // A new one each time: jadx's own goes on wrong after a file cut short.
        ICodeInfo text =
                within(
                        budget,
                        () ->
                                decode(
                                        file,
                                        (size, in) ->
                                                new Xml(jadx.getRoot(), budget, limit, size)
                                                        .parse(in)));
        // Not jadx's own way: it would believe what stopped this one.
        if (text == null) text = new SimpleCodeInfo(DAMAGED);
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
                            var parser = new Table(jadx.getRoot(), budget.left, size);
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

    /** As jadx gives it to a decoder. */
    private static long sizeOf(ResourceFile file) {
        try {
            return ResourcesLoader.decodeStream(file, (size, in) -> size);
        } catch (JadxException e) {
            return 0;
        }
    }

    /** Null if jadx could not. */
    private static <T> @Nullable T decode(
            ResourceFile file, ResourcesLoader.ResourceDecoder<T> decoder) {
        try {
            return ResourcesLoader.decodeStream(file, decoder);
        } catch (JadxException e) {
            if (e.getCause() instanceof TooLargeException tooLarge) throw tooLarge;
            log.warn("Cannot read {}: {}", file.getOriginalName(), String.valueOf(e.getCause()));
            return null;
        }
    }

    /** jadx's parser of XML, its strings counted as they are read. */
    private static final class Xml extends BinaryXMLParser {
        private final long limit;
        private final Budget written;

        Xml(RootNode root, Budget written, long limit, long size) {
            super(root);
            this.limit = limit;
            this.written = written;
            written.begin = () -> is = new BoundedStream(is, size, null);
        }

        @Override
        protected BinaryXMLStrings parseStringPoolNoSize(long start, long end) throws IOException {
            var strings = super.parseStringPoolNoSize(start, end);
            var read = new Budget(limit);
            read.end = written.end;
            return new Strings(strings, read, Integer.MAX_VALUE);
        }
    }

    /** Gives jadx our parser for the table it reads while loading. */
    private static final class Loading implements IResTableParserProvider {
        private @Nullable RootNode root;

        @Override
        public void init(RootNode root) {
            this.root = root;
        }

        @Override
        public @Nullable IResTableParser getParser(ResourceFile file) {
            return file.getOriginalName().endsWith(".arsc")
                    ? new Named(root, tableLimit(), sizeOf(file))
                    : null;
        }
    }

    /** A table whose names, {@code type/name}, are within the limit too. */
    private static final class Named extends Table {
        private final long limit;

        Named(RootNode root, long limit, long size) {
            super(root, limit, size);
            this.limit = limit;
        }

        @Override
        public void decode(InputStream in) throws IOException {
            super.decode(in);
            var names = new Budget(limit);
            // One name for each id, in however many languages; of several, the longest counts.
            var longest = new HashMap<Integer, Integer>();
            for (ResourceEntry e : getResStorage().getResources()) {
                int length = 1 + e.getTypeName().length() + e.getKeyName().length();
                int before = longest.getOrDefault(e.getId(), 0);
                if (length <= before) continue;
                names.take(length - before);
                longest.put(e.getId(), length);
            }
        }
    }

    /** jadx's parser of tables, the strings of its pools counted as they are read. */
    private static class Table extends ResTableBinaryParser {
        private final Budget budget;
        private final long size;

        /** Reading a package's pools, of the names of types and resources; not the values'. */
        private boolean names;

        Table(RootNode root, long limit, long size) {
            super(root);
            this.budget = new Budget(limit);
            this.size = size;
        }

        @Override
        public void decode(InputStream in) throws IOException {
            super.decode(new Ending(in));
        }

        private void bound() {
            if (!(is instanceof BoundedStream)) {
                is = new BoundedStream(is, size, new Budget(MAX_VALUES));
            }
        }

        /** jadx calls this one for the pools of a package only. */
        @Override
        protected BinaryXMLStrings parseStringPool() throws IOException {
            names = true;
            bound();
            try {
                return super.parseStringPool();
            } finally {
                names = false;
            }
        }

        @Override
        protected BinaryXMLStrings parseStringPoolNoSize(long start, long end) throws IOException {
            bound();
            int longest = names ? MAX_NAME : Integer.MAX_VALUE;
            return new Strings(super.parseStringPoolNoSize(start, end), budget, longest);
        }
    }

    /**
     * A pool of strings. jadx keeps a copy of each it is asked for, and many places of a pool can
     * be the same long string.
     */
    private static final class Strings extends BinaryXMLStrings {
        private final BinaryXMLStrings pool;
        private final Budget budget;
        private final int longest;
        private final Set<Integer> read = new HashSet<>();

        Strings(BinaryXMLStrings pool, Budget budget, int longest) {
            this.pool = pool;
            this.budget = budget;
            this.longest = longest;
        }

        @Override
        public String get(int id) {
            String s = pool.get(id);
            if (s.length() > longest) throw new TooLargeException();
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
