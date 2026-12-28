package forja.adapter;

import forja.protocol.ApkSummaryResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.FilterNode;
import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import forja.protocol.Range;
import forja.protocol.ResourceContentResult;
import forja.protocol.ResourceType;
import forja.protocol.TreeNode;
import jadx.api.JadxDecompiler;
import jadx.api.ResourceFile;
import jadx.api.ResourcesLoader;
import jadx.core.xmlgen.ResContainer;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Supplier;
import java.util.function.UnaryOperator;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The APK's resources (S2-10): a tree of folders and files after the packages, and what each file
 * holds. The {@code res/values/*.xml} jadx makes from {@code resources.arsc} go where Android would
 * have them, next to the real files of {@code res/}.
 *
 * <p>Built the first time it is asked for: decoding the table takes half a second in a mid-sized
 * APK, which opening the project does not wait for. A file's content is read when it is opened,
 * within the limits of RNF-18.
 */
final class ResourceTree {

    private static final Logger log = LoggerFactory.getLogger(ResourceTree.class);

    /** Text above this many bytes is described, not shown (RNF-18). */
    static final long TEXT_LIMIT = 8_000_000;

    /** Images above this many bytes are described, not shown (RNF-18). */
    static final long IMAGE_LIMIT = 16_000_000;

    /** The first bytes looked at to tell text from binary. */
    private static final int SNIFF = 8192;

    static final String MANIFEST = "AndroidManifest.xml";

    private static final Comparator<String> BY_NAME =
            String.CASE_INSENSITIVE_ORDER.thenComparing(Comparator.naturalOrder());

    /**
     * The most folders and characters of a path. An APK can name thousands, and each folder keeps
     * its whole path.
     */
    static final int MAX_DEPTH = 32;

    static final int MAX_PATH = 1024;
    private static final int MAX_NAME = 255;

    /** A file: one of the APK's, or a {@code res/values} file jadx made from the table. */
    private record Entry(
            String path, String type, @Nullable ResourceFile file, @Nullable ResContainer text) {}

    private static final class Folder {
        final String path; // "" for the root, else ends with '/'
        final TreeMap<String, Folder> subs = new TreeMap<>(BY_NAME);
        final TreeMap<String, Entry> files = new TreeMap<>(BY_NAME);
        int count;

        Folder(String path) {
            this.path = path;
        }

        String name() {
            String p = path.substring(0, path.length() - 1);
            return p.substring(p.lastIndexOf('/') + 1);
        }

        int countFiles() {
            count = files.size();
            for (Folder sub : subs.values()) count += sub.countFiles();
            return count;
        }
    }

    /** {@code tooLarge}: the paths of the tables left out for the size of their text. */
    private record Built(
            Folder root,
            Map<String, Folder> folders,
            Map<String, Entry> files,
            Set<String> tooLarge) {}

    private final JadxDecompiler jadx;
    private final Supplier<UnaryOperator<String>> manifestNames;
    private final ResourceDecoder decoder;
    private volatile @Nullable Built built;

    /**
     * @param manifestNames gives, for the names of now, what {@link ManifestAnnotations#of} asks
     *     for
     */
    ResourceTree(JadxDecompiler jadx, Supplier<UnaryOperator<String>> manifestNames) {
        this.jadx = jadx;
        this.manifestNames = manifestNames;
        this.decoder = new ResourceDecoder(jadx);
    }

    boolean isEmpty() {
        return files().isEmpty();
    }

    /**
     * The files inside the inputs (an APK, an AAR…). jadx also lists the inputs themselves when
     * they are loose files (a .dex, a .smali), by their path on disk: they are not the APK's, and
     * their path must not show.
     */
    private List<ResourceFile> files() {
        return jadx.getResources().stream().filter(f -> f.getZipEntry() != null).toList();
    }

    /** The node that holds them all; the app gives it its name. */
    static TreeNode rootNode() {
        return new TreeNode(NodeIds.ofResource(""), NodeKind.RESOURCES, "", true);
    }

    /**
     * The files and folders in a folder: the Manifest first (the one most looked at), then the
     * folders, then the files, each by name.
     *
     * @throws UnknownNodeException if it is not a folder or a file of the resources
     */
    List<TreeNode> children(String nodeId) {
        Built b = built();
        String path = NodeIds.resourcePath(nodeId);
        if (b.files.containsKey(path)) return List.of();
        Folder folder = b.folders.get(path);
        if (folder == null) throw new UnknownNodeException(nodeId);
        var out = new ArrayList<TreeNode>();
        Entry manifest = folder == b.root ? folder.files.get(MANIFEST) : null;
        if (manifest != null) out.add(fileNode(manifest));
        folder.subs.values().forEach(sub -> out.add(folderNode(sub)));
        folder.files.values().stream()
                .filter(e -> e != manifest)
                .forEach(e -> out.add(fileNode(e)));
        return out;
    }

    /** The resources' part of a filtered tree: the files whose name matches, and their way. */
    record Filtered(@Nullable FilterNode root, int matches) {}

    /**
     * The files whose name contains {@code query} (case-insensitive); with a {@code /}, their path.
     * At most {@code room} are kept; all are counted.
     */
    Filtered filter(String query, int room, Runnable checkCancelled) {
        if (isEmpty()) return new Filtered(null, 0);
        Built b = built();
        var walk = new Walk(query, room, checkCancelled);
        List<FilterNode> kids = walk.folder(b.root);
        return new Filtered(
                kids.isEmpty() ? null : new FilterNode(rootNode(), null, kids), walk.matches);
    }

    private final class Walk {
        final String needle;
        final String folded;
        final boolean byPath;
        final int room;
        final Runnable checkCancelled;
        int matches;
        int visited;

        Walk(String query, int room, Runnable checkCancelled) {
            this.needle = LookAlikes.lower(query);
            this.folded = LookAlikes.lower(LookAlikes.fold(query));
            this.byPath = needle.indexOf('/') >= 0;
            this.room = room;
            this.checkCancelled = checkCancelled;
        }

        List<FilterNode> folder(Folder folder) {
            var out = new ArrayList<FilterNode>();
            Entry manifest = folder.path.isEmpty() ? folder.files.get(MANIFEST) : null;
            if (manifest != null) file(manifest, out);
            for (Folder sub : folder.subs.values()) {
                List<FilterNode> kids = folder(sub);
                if (!kids.isEmpty()) out.add(new FilterNode(folderNode(sub), null, kids));
            }
            for (Entry e : folder.files.values()) {
                if (e != manifest) file(e, out);
            }
            return out;
        }

        void file(Entry e, List<FilterNode> out) {
            if ((visited++ & 1023) == 0) checkCancelled.run();
            String name = nameOf(e.path);
            String hay = byPath ? e.path : name;
            int at = LookAlikes.lower(hay).indexOf(needle);
            String look = at < 0 ? LookAlikes.fold(hay) : hay;
            if (look != hay) at = LookAlikes.lower(look).indexOf(folded); // S2-21
            if (at < 0 || ++matches > room) return;
            // On the name: a path query marks what of it falls in the name.
            int nameStart = byPath ? e.path.length() - name.length() : 0;
            int start = Math.max(at, nameStart) - nameStart;
            int end = Math.max(at + needle.length(), nameStart) - nameStart;
            out.add(new FilterNode(fileNode(e), new Range(start, Math.max(start, end)), List.of()));
        }
    }

    /** The kinds of file a search looks into (S2-07). */
    private static final Set<String> SEARCHED =
            Set.of(
                    ResourceType.MANIFEST,
                    ResourceType.XML,
                    ResourceType.TABLE,
                    ResourceType.TEXT,
                    ResourceType.JSON);

    /** The files that may hold text, for a search (S2-07): the Manifest first, then by path. */
    List<TreeNode> textFiles() {
        return built().files.values().stream()
                .filter(e -> SEARCHED.contains(e.type) || isBundle(e))
                .sorted(
                        Comparator.comparing((Entry e) -> !e.path.equals(MANIFEST))
                                .thenComparing(e -> e.path, BY_NAME))
                .map(ResourceTree::fileNode)
                .toList();
    }

    /** JavaScript as React Native packs it (S3-14), by its name: Hermes bytecode or text. */
    private static boolean isBundle(Entry e) {
        return e.type.equals(ResourceType.OTHER)
                && (e.path.endsWith(".bundle") || e.path.endsWith(".hbc"));
    }

    /**
     * What a search reads of a file: its text, if it has one, and whether it failed.
     *
     * @param hermes it has no text but the tables of {@link #hermesFile}
     */
    record Searchable(@Nullable String code, boolean failed, boolean hermes) {}

    /**
     * A file's text for a search (S2-07). It failed if it is too large, or if jadx could not decode
     * it, which gives a stack trace for a text, or no table at all.
     */
    Searchable searchable(String nodeId) {
        Entry e = built().files.get(NodeIds.resourcePath(nodeId));
        if (e == null) throw new UnknownNodeException(nodeId);
        if (e.type.equals(ResourceType.TABLE) && e.text == null) {
            return new Searchable(null, true, false);
        }
        ResourceContentResult r = content(nodeId);
        if (r.code() != null && isDecodeError(e, r.code())) {
            return new Searchable(null, true, false);
        }
        boolean hermes = ResourceContentResult.SHOW_HERMES.equals(r.show());
        // Unity's packages end in .bundle too: a large one that is not text was not to be searched.
        boolean failed = r.tooLarge() && !(isBundle(e) && isBinary(e.file));
        return new Searchable(r.code(), failed, hermes);
    }

    /** What jadx writes in place of a binary XML it could not decode. */
    private static boolean isDecodeError(Entry e, String code) {
        return e.file != null
                && (e.type.equals(ResourceType.MANIFEST) || e.type.equals(ResourceType.XML))
                && code.startsWith("Error decode " + e.file.getType().toString().toLowerCase());
    }

    /** The app's package in the Manifest; {@code ""} without one that can be read. */
    String manifestPackage() {
        try {
            if (!built().files.containsKey(MANIFEST)) return "";
            String code = content(NodeIds.ofResource(MANIFEST)).code();
            return code == null ? "" : ManifestAnnotations.packageName(code);
        } catch (RuntimeException | StackOverflowError e) {
            log.warn("jadx could not decode the Manifest", e);
            return "";
        }
    }

    /** The Manifest's text; without it, why: a status of {@link ApkSummaryResult}. */
    record Manifest(@Nullable String text, @Nullable String why) {}

    Manifest manifest() {
        Entry e = built().files.get(MANIFEST);
        if (e == null) return new Manifest(null, ApkSummaryResult.NONE);
        try {
            ResourceContentResult r = content(NodeIds.ofResource(MANIFEST));
            if (r.tooLarge()) return new Manifest(null, ApkSummaryResult.TOO_LARGE);
            if (r.code() != null && !isDecodeError(e, r.code()))
                return new Manifest(r.code(), null);
        } catch (RuntimeException | StackOverflowError ex) {
            log.warn("jadx could not decode the Manifest", ex);
        }
        return new Manifest(null, ApkSummaryResult.UNREADABLE);
    }

    /** A {@code res/values} file jadx made from the table, its text as {@link #content} has it. */
    record ValuesFile(String path, Supplier<String> text) {}

    /** The files of one type the table has, one for each configuration. */
    List<ValuesFile> valuesFiles() {
        return built().files.values().stream()
                .filter(e -> e.text != null)
                .map(e -> new ValuesFile(e.path, () -> unixLines(e.text.getText().getCodeStr())))
                .toList();
    }

    /** Whether the APK has a table that jadx could not decode. */
    boolean tableFailed() {
        return built().files.values().stream()
                .anyMatch(e -> e.type.equals(ResourceType.TABLE) && e.text == null);
    }

    /**
     * What a file holds, within the limits: its text, its image, or what it is.
     *
     * @throws UnknownNodeException if it is not a file of the resources
     */
    ResourceContentResult content(String nodeId) {
        Entry e = built().files.get(NodeIds.resourcePath(nodeId));
        if (e == null) throw new UnknownNodeException(nodeId);
        ResourceContentResult r = read(nodeId, e);
        String apkPath = e.file == null ? null : clean(e.file.getOriginalName());
        if (apkPath == null || apkPath.equals(e.path)) return r;
        return new ResourceContentResult(
                r.nodeId(),
                r.type(),
                r.size(),
                r.show(),
                r.tooLarge(),
                r.language(),
                r.code(),
                r.annotations(),
                r.mime(),
                r.data(),
                apkPath);
    }

    private ResourceContentResult read(String nodeId, Entry e) {
        if (e.text != null) {
            String code = unixLines(e.text.getText().getCodeStr());
            return text(nodeId, e.type, code.length(), "xml", code, List.of());
        }
        ResourceFile file = e.file;
        if (file == null) throw new UnknownNodeException(nodeId);
        long size = sizeOf(file);
        return switch (e.type) {
            case ResourceType.MANIFEST, ResourceType.XML -> xml(nodeId, e, file, size);
            case ResourceType.IMAGE -> image(nodeId, e, file, size);
            case ResourceType.TEXT, ResourceType.JSON, ResourceType.OTHER ->
                    maybeText(nodeId, e, file, size);
            default ->
                    built().tooLarge.contains(e.path)
                            ? tooLarge(nodeId, e.type, size)
                            : described(nodeId, e.type, size, false);
        };
    }

    private ResourceContentResult xml(String nodeId, Entry e, ResourceFile file, long size) {
        if (size > TEXT_LIMIT) return described(nodeId, e.type, size, true);
        ResContainer c;
        try {
            c = decoder.xml(file, TEXT_LIMIT);
        } catch (ResourceDecoder.TooLargeException tooLarge) {
            return tooLarge(nodeId, e.type, size);
        }
        if (c.getDataType() != ResContainer.DataType.TEXT) return maybeText(nodeId, e, file, size);
        String code = unixLines(c.getText().getCodeStr());
        // Decoded, binary XML is several times its size in the APK: the limit is on the text.
        if (code.length() > TEXT_LIMIT) return described(nodeId, e.type, code.length(), true);
        List<CodeAnnotation> annotations =
                e.type.equals(ResourceType.MANIFEST)
                        ? ManifestAnnotations.of(code, manifestNames.get())
                        : List.of();
        return text(nodeId, e.type, size, "xml", code, annotations);
    }

    private ResourceContentResult image(String nodeId, Entry e, ResourceFile file, long size) {
        if (size > IMAGE_LIMIT) return described(nodeId, e.type, size, true);
        byte[] bytes = read(file, IMAGE_LIMIT);
        if (bytes == null) return described(nodeId, e.type, size, true);
        String mime = imageMime(bytes);
        if (mime == null) return described(nodeId, e.type, size, false);
        return new ResourceContentResult(
                nodeId,
                e.type,
                bytes.length,
                ResourceContentResult.SHOW_IMAGE,
                false,
                null,
                null,
                List.of(),
                mime,
                Base64.getEncoder().encodeToString(bytes),
                null);
    }

    /**
     * A file that may be text (a .txt, a .json, one jadx has no type for): shown if it reads so.
     */
    private ResourceContentResult maybeText(String nodeId, Entry e, ResourceFile file, long size) {
        // Before the limit of a text: a Hermes bundle is often over it.
        if (isHermes(file)) return hermes(nodeId, e.type, size);
        if (size > TEXT_LIMIT) return described(nodeId, e.type, size, true);
        byte[] bytes = read(file, TEXT_LIMIT);
        if (bytes == null) return described(nodeId, e.type, size, true);
        String decoded = textOf(bytes);
        if (decoded == null) return described(nodeId, e.type, bytes.length, false);
        String code = unixLines(decoded);
        return text(nodeId, e.type, bytes.length, languageOf(e.path), code, List.of());
    }

    /**
     * With {@code \n} alone between lines: the editor counts a line break as one position, so
     * offsets into a text with {@code \r\n} would drift by one a line.
     */
    private static String unixLines(String code) {
        if (code.indexOf('\r') < 0) return code;
        return code.replace("\r\n", "\n").replace('\r', '\n');
    }

    private static ResourceContentResult text(
            String nodeId,
            String type,
            long size,
            String language,
            String code,
            List<CodeAnnotation> annotations) {
        return text(nodeId, type, size, language, code, annotations, TEXT_LIMIT);
    }

    /**
     * Text for the editor, if it is within {@code limit} characters (RNF-18); else described as too
     * large. Every text passes here: what jadx decodes (the table's values, binary XML) has no size
     * in the APK to check before.
     */
    static ResourceContentResult text(
            String nodeId,
            String type,
            long size,
            String language,
            String code,
            List<CodeAnnotation> annotations,
            long limit) {
        if (code.length() > limit) return described(nodeId, type, code.length(), true);
        return new ResourceContentResult(
                nodeId,
                type,
                size,
                ResourceContentResult.SHOW_TEXT,
                false,
                language,
                code,
                annotations,
                null,
                null,
                null);
    }

    /** What was not decoded whole: of its text it is only known that it goes past the limit. */
    private static ResourceContentResult tooLarge(String nodeId, String type, long size) {
        return described(nodeId, type, Math.max(size, TEXT_LIMIT + 1), true);
    }

    private static ResourceContentResult described(
            String nodeId, String type, long size, boolean tooLarge) {
        return new ResourceContentResult(
                nodeId,
                type,
                size,
                ResourceContentResult.SHOW_FILE,
                tooLarge,
                null,
                null,
                List.of(),
                null,
                null,
                null);
    }

    private static ResourceContentResult hermes(String nodeId, String type, long size) {
        return new ResourceContentResult(
                nodeId,
                type,
                size,
                ResourceContentResult.SHOW_HERMES,
                false,
                null,
                null,
                List.of(),
                null,
                null,
                null);
    }

    private static boolean isHermes(ResourceFile file) {
        try {
            byte[] head = ResourcesLoader.decodeStream(file, (size, in) -> in.readNBytes(8));
            return head != null && HermesFile.isHermes(head);
        } catch (Exception e) {
            return false; // read whole next, which says why it cannot be
        }
    }

    private static boolean isBinary(ResourceFile file) {
        try {
            byte[] head = ResourcesLoader.decodeStream(file, (size, in) -> in.readNBytes(SNIFF));
            for (byte b : head) if (b == 0) return true;
        } catch (Exception e) {
            // Not known: it counts as one that could not be searched.
        }
        return false;
    }

    /**
     * The functions and strings of a Hermes file (S3-14).
     *
     * @throws UnknownNodeException if it is not a file of the resources
     * @throws HermesFormatException if it is not one Forja can read
     */
    HermesFile hermesFile(String nodeId, Runnable checkCancelled) {
        Entry e = built().files.get(NodeIds.resourcePath(nodeId));
        if (e == null || e.file == null) throw new UnknownNodeException(nodeId);
        if (sizeOf(e.file) > HermesFile.MAX_BYTES) {
            throw new HermesFormatException("too large to read");
        }
        byte[] bytes = read(e.file, HermesFile.MAX_BYTES);
        if (bytes == null) throw new HermesFormatException("too large to read");
        checkCancelled.run();
        return HermesFile.parse(bytes, checkCancelled);
    }

    /** A file's path in the tree. */
    static String pathOf(ResourceFile file) {
        return clean(file.getDeobfName());
    }

    /** At most {@code limit} bytes of the file; null if it has more. */
    private static byte @Nullable [] read(ResourceFile file, long limit) {
        try {
            byte[] bytes =
                    ResourcesLoader.decodeStream(
                            file, (size, in) -> in.readNBytes((int) limit + 1));
            return bytes == null || bytes.length > limit ? null : bytes;
        } catch (Exception e) {
            throw new IllegalStateException(
                    "jadx could not read " + file.getOriginalName() + ": " + e.getMessage(), e);
        }
    }

    /**
     * The bytes as UTF-8 text, or null if they are not text: a NUL in the first bytes, or a
     * sequence that is not UTF-8.
     */
    static @Nullable String textOf(byte[] bytes) {
        int n = Math.min(bytes.length, SNIFF);
        for (int i = 0; i < n; i++) if (bytes[i] == 0) return null;
        int from =
                bytes.length >= 3
                                && (bytes[0] & 0xff) == 0xEF
                                && (bytes[1] & 0xff) == 0xBB
                                && (bytes[2] & 0xff) == 0xBF
                        ? 3
                        : 0;
        try {
            return StandardCharsets.UTF_8
                    .newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes, from, bytes.length - from))
                    .toString();
        } catch (CharacterCodingException e) {
            return null;
        }
    }

    /** The media type of an image Chromium shows, from its first bytes; null for any other. */
    static @Nullable String imageMime(byte[] b) {
        if (startsWith(b, 0x89, 'P', 'N', 'G')) return "image/png";
        if (startsWith(b, 0xFF, 0xD8, 0xFF)) return "image/jpeg";
        if (startsWith(b, 'G', 'I', 'F', '8')) return "image/gif";
        if (startsWith(b, 'B', 'M')) return "image/bmp";
        if (b.length >= 12
                && startsWith(b, 'R', 'I', 'F', 'F')
                && b[8] == 'W'
                && b[9] == 'E'
                && b[10] == 'B'
                && b[11] == 'P') {
            return "image/webp";
        }
        return null;
    }

    private static boolean startsWith(byte[] b, int... head) {
        if (b.length < head.length) return false;
        for (int i = 0; i < head.length; i++) if ((b[i] & 0xff) != head[i]) return false;
        return true;
    }

    private static String languageOf(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".json")) return "json";
        if (lower.endsWith(".xml")) return "xml";
        return "plain";
    }

    private static long sizeOf(ResourceFile file) {
        var entry = file.getZipEntry();
        return entry == null ? -1 : entry.getUncompressedSize();
    }

    /** The kind of file, for its icon and how it is shown. */
    static String typeOf(ResourceFile file) {
        return switch (file.getType()) {
            case MANIFEST -> ResourceType.MANIFEST;
            case XML -> ResourceType.XML;
            case ARSC -> ResourceType.TABLE;
            case IMG -> ResourceType.IMAGE;
            case TEXT, HTML -> ResourceType.TEXT;
            case JSON -> ResourceType.JSON;
            case CODE -> ResourceType.DEX;
            case LIB -> ResourceType.NATIVE;
            case FONT -> ResourceType.FONT;
            case ARCHIVE, APK -> ResourceType.ARCHIVE;
            case VIDEOS, SOUNDS -> ResourceType.MEDIA;
            default -> ResourceType.OTHER;
        };
    }

    private TreeNode folderNode(Folder f) {
        return new TreeNode(NodeIds.ofResource(f.path), NodeKind.FOLDER, f.name(), true, f.count);
    }

    private static TreeNode fileNode(Entry e) {
        return new TreeNode(
                NodeIds.ofResource(e.path),
                NodeKind.FILE,
                nameOf(e.path),
                false,
                null,
                null,
                e.type,
                null);
    }

    private static String nameOf(String path) {
        return path.substring(path.lastIndexOf('/') + 1);
    }

    private Built built() {
        Built b = built;
        if (b != null) return b;
        synchronized (this) {
            if (built == null) built = build();
            return built;
        }
    }

    private Built build() {
        var root = new Folder("");
        var folders = new java.util.HashMap<String, Folder>();
        var files = new java.util.HashMap<String, Entry>();
        folders.put("", root);
        var tooLarge = new java.util.HashSet<String>();
        var budget = ResourceDecoder.forTables();
        for (ResourceFile file : files()) {
            String type = typeOf(file);
            ResContainer table = null;
            if (type.equals(ResourceType.TABLE)) {
                try {
                    table = decoder.table(file, budget);
                    for (ResContainer sub : table.getSubFiles()) {
                        if (sub.getDataType() == ResContainer.DataType.TEXT) {
                            add(
                                    root,
                                    folders,
                                    files,
                                    new Entry(
                                            valuesPath(sub.getName()),
                                            ResourceType.XML,
                                            null,
                                            sub));
                        }
                    }
                } catch (RuntimeException e) {
                    if (e instanceof ResourceDecoder.TooLargeException) {
                        tooLarge.add(clean(file.getDeobfName()));
                    }
                    log.warn("jadx could not decode {}", file.getOriginalName(), e);
                    table = null;
                }
            }
            ResContainer text =
                    table != null
                                    && table.getDataType() == ResContainer.DataType.RES_TABLE
                                    && table.getText() != null
                            ? table
                            : null;
            add(root, folders, files, new Entry(clean(file.getDeobfName()), type, file, text));
        }
        root.countFiles();
        return new Built(root, folders, files, tooLarge);
    }

    /** A path with no empty, `.` or `..` parts: only a name in the tree, never a file written. */
    static String clean(String path) {
        var parts = new ArrayList<String>();
        for (String part : path.replace('\\', '/').split("/")) {
            if (!part.isEmpty() && !part.equals(".") && !part.equals("..")) parts.add(part);
        }
        String whole = String.join("/", parts);
        if (parts.size() <= MAX_DEPTH && whole.length() <= MAX_PATH) return whole;
        return shortened(parts, whole);
    }

    /**
     * The first folders and the name, which is what the user looks for. The hash of the whole path
     * stands for the rest, so that no file takes the place of another.
     */
    private static String shortened(List<String> parts, String whole) {
        String name = end(parts.getLast(), MAX_NAME);
        var out = new StringBuilder();
        for (String folder : parts.subList(0, Math.min(parts.size() - 1, MAX_DEPTH - 2))) {
            if (out.length() + folder.length() > MAX_PATH - MAX_NAME - 32) break;
            out.append(folder).append('/');
        }
        return out.append('…').append(hash(whole)).append('/').append(name).toString();
    }

    /**
     * The path of a file jadx made from the table: a folder of {@code res} and a name, which is the
     * one the table gives a type, whatever it has in it.
     */
    static String valuesPath(String path) {
        int folder = path.indexOf('/', path.indexOf('/') + 1);
        String name = path.substring(folder + 1);
        String flat = name.replace('/', '_').replace('\\', '_');
        if (folder < 0 || flat.equals(name)) return clean(path);
        // Another type may have the flat name as its own.
        return clean(
                path.substring(0, folder + 1) + "…" + hash(name) + "_" + end(flat, MAX_NAME / 2));
    }

    /** The last characters of a name, where its extension is; none of them cut in two. */
    private static String end(String name, int length) {
        if (name.length() <= length) return name;
        int from = name.length() - length;
        if (Character.isLowSurrogate(name.charAt(from))) from++;
        return "…" + name.substring(from);
    }

    private static String hash(String text) {
        return sha256(text).substring(0, 16);
    }

    private static String sha256(String text) {
        try {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_16LE);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e); // every JVM has it
        }
    }

    private static void add(
            Folder root, Map<String, Folder> folders, Map<String, Entry> files, Entry e) {
        if (e.path.isEmpty() || files.containsKey(e.path)) return;
        Folder at = root;
        int slash;
        int from = 0;
        while ((slash = e.path.indexOf('/', from)) >= 0) {
            String sub = e.path.substring(0, slash + 1);
            Folder parent = at;
            at =
                    folders.computeIfAbsent(
                            sub,
                            p -> {
                                var f = new Folder(p);
                                parent.subs.put(f.name(), f);
                                return f;
                            });
            from = slash + 1;
        }
        // A file and a folder of the same name: the folder keeps the name.
        if (folders.containsKey(e.path + "/")) return;
        at.files.put(nameOf(e.path), e);
        files.put(e.path, e);
    }
}
