package forja.adapter;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.stream.Stream;
import java.util.zip.CRC32C;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The code a search decompiled, in a file of this computer (S3-08, RNF-05): the first search after
 * opening the APK again reads it instead of decompiling everything. One file per APK, {@code
 * <folder>/<sha256>/search-text}, that only its user can read:
 *
 * <pre>
 * header   "FORJATXT", format (int), key (32 bytes)
 * record   name length (short), text length (int), data length (int), CRC32C (int), name, data
 * </pre>
 *
 * <p>The key says what the code depends on besides the names the user gives: another one starts the
 * file again. Records are only added, so a crash loses the last one at most: the first that is not
 * sound ends the reading, and what comes after is cut. The checksum finds damage, not malice:
 * whoever can write here is already the user. The worst a false file does is a wrong search result,
 * as the code shown never comes from here.
 *
 * <p>Any failure of the disk ends the store until the APK is opened again, and nothing else.
 * Thread-safe.
 */
final class TextStore implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(TextStore.class);

    static final String FILE = "search-text";

    private static final byte[] MAGIC = "FORJATXT".getBytes(StandardCharsets.US_ASCII);
    private static final int FORMAT = 1;
    private static final int KEY = 32;
    static final int HEADER = MAGIC.length + Integer.BYTES + KEY;
    static final int RECORD_HEAD = Short.BYTES + 3 * Integer.BYTES;

    /** More than {@link CodeTexts} keeps in memory. */
    private static final long MAX_FILE = 160L << 20;

    /** Of one class, uncompressed. */
    static final int MAX_TEXT = 16 << 20;

    interface Sink {
        void text(String name, byte[] data, int length);
    }

    private final Path path;
    private final byte[] key;

    /**
     * Null once closed or failed. A plain file: a channel closes when its thread is interrupted.
     */
    private @Nullable RandomAccessFile file;

    /** Whether this process may write: another Forja with the same APK open only reads. */
    private final boolean writes;

    /** Where the sound records end, once read. */
    private long end = -1;

    private TextStore(Path path, byte[] key, RandomAccessFile file, boolean writes) {
        this.path = path;
        this.key = key;
        this.file = file;
        this.writes = writes;
    }

    /** The store of an APK; null if there can be none, which is only logged. */
    static @Nullable TextStore open(Path folder, String sha256, List<String> dependsOn) {
        RandomAccessFile file = null;
        try {
            Path dir = folder.resolve(sha256);
            var mine = PosixFilePermissions.fromString("rwx------");
            Files.createDirectories(folder);
            // Its names say which APKs they are.
            Files.setPosixFilePermissions(folder, mine);
            if (!Files.exists(dir, LinkOption.NOFOLLOW_LINKS)) {
                Files.createDirectory(dir, PosixFilePermissions.asFileAttribute(mine));
            }
            if (!Files.isDirectory(dir, LinkOption.NOFOLLOW_LINKS)) {
                throw new IOException("not a folder");
            }
            Files.setPosixFilePermissions(dir, mine);
            Path path = dir.resolve(FILE);
            if (Files.exists(path, LinkOption.NOFOLLOW_LINKS)
                    && !Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) {
                throw new IOException("not a regular file");
            }
            file = new RandomAccessFile(path.toFile(), "rw");
            Files.setPosixFilePermissions(path, PosixFilePermissions.fromString("rw-------"));
            // Freed as the file closes.
            var store = new TextStore(path, keyOf(dependsOn), file, lock(file) != null);
            store.start();
            return store;
        } catch (IOException | RuntimeException e) {
            log.warn("The code searched will not be kept on disk: {}", e.toString());
            if (file != null) closeQuietly(file);
            return null;
        }
    }

    private static @Nullable FileLock lock(RandomAccessFile file) throws IOException {
        try {
            return file.getChannel().tryLock();
        } catch (OverlappingFileLockException e) {
            return null; // By this very process, for a project that is closing.
        }
    }

    private static byte[] keyOf(List<String> dependsOn) {
        MessageDigest sha = sha256();
        for (String part : dependsOn) {
            byte[] bytes = part.getBytes(StandardCharsets.UTF_8);
            sha.update(ByteBuffer.allocate(Integer.BYTES).putInt(bytes.length).flip());
            sha.update(bytes);
        }
        return sha.digest();
    }

    /**
     * What identifies this build of the adapter, whose passes also decide the code: the digest of
     * its jar or, built from source, of its classes.
     */
    static String adapterBuild() throws IOException {
        Path from;
        try {
            from =
                    Path.of(
                            TextStore.class
                                    .getProtectionDomain()
                                    .getCodeSource()
                                    .getLocation()
                                    .toURI());
        } catch (URISyntaxException e) {
            throw new IOException(e);
        }
        MessageDigest sha = sha256();
        try (Stream<Path> files = Files.walk(from)) {
            for (Path file : files.filter(Files::isRegularFile).sorted().toList()) {
                sha.update(Files.readAllBytes(file));
            }
        }
        return HexFormat.of().formatHex(sha.digest());
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every JDK has SHA-256", e);
        }
    }

    /** Leaves the file with this key's header: as it was if it had it, or empty. */
    private void start() throws IOException {
        boolean ours = isOurs();
        if (writes) {
            if (!ours) {
                file.setLength(0);
                file.seek(0);
                file.write(header());
                end = HEADER;
            }
            // The app drops first the ones not used for longest.
            Files.setLastModifiedTime(path, FileTime.from(Instant.now()));
        } else if (!ours) {
            throw new IOException("in use by another Forja");
        }
    }

    private byte[] header() {
        return ByteBuffer.allocate(HEADER).put(MAGIC).putInt(FORMAT).put(key).array();
    }

    private boolean isOurs() throws IOException {
        byte[] start = new byte[HEADER];
        file.seek(0);
        return file.length() >= HEADER
                && file.length() <= MAX_FILE
                && file.read(start) == HEADER
                && Arrays.equals(start, header());
    }

    /** Gives each text kept to {@code sink}, in the order they were added. */
    synchronized void readAll(Sink sink) {
        if (file == null) return;
        try {
            // The Forja that writes may have started it again since, with other options.
            if (!isOurs()) throw new IOException("started again by another Forja");
            long length = file.length();
            long at = HEADER;
            file.seek(at);
            // Not closed: it would close the file.
            var plain = new FileInputStream(file.getFD());
            var in = new DataInputStream(new BufferedInputStream(plain, 1 << 16));
            while (length - at >= RECORD_HEAD) {
                int nameLength = in.readUnsignedShort();
                int textLength = in.readInt();
                int dataLength = in.readInt();
                int crc = in.readInt();
                long left = length - at - RECORD_HEAD;
                // Before making room for it.
                if (nameLength == 0
                        || textLength < 0
                        || textLength > MAX_TEXT
                        || dataLength <= 0
                        || (long) nameLength + dataLength > left) {
                    break;
                }
                byte[] name = in.readNBytes(nameLength);
                byte[] data = in.readNBytes(dataLength);
                if (name.length < nameLength || data.length < dataLength) break;
                if (crc != crc(name, data, textLength)) break;
                sink.text(new String(name, StandardCharsets.UTF_8), data, textLength);
                at += RECORD_HEAD + nameLength + dataLength;
            }
            end = at;
            if (writes && at < length) file.setLength(at);
        } catch (IOException e) {
            fail(e);
        }
    }

    /** Adds a text, if there is room. Only after {@link #readAll}, which finds where. */
    synchronized void append(String name, byte[] data, int length) {
        if (file == null || !writes || end < 0) return;
        byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
        int size = RECORD_HEAD + nameBytes.length + data.length;
        if (nameBytes.length > 0xffff || length > MAX_TEXT || end + size > MAX_FILE) return;
        ByteBuffer record =
                ByteBuffer.allocate(size)
                        .putShort((short) nameBytes.length)
                        .putInt(length)
                        .putInt(data.length)
                        .putInt(crc(nameBytes, data, length))
                        .put(nameBytes)
                        .put(data);
        try {
            file.seek(end);
            file.write(record.array());
            end += size;
        } catch (IOException e) {
            fail(e);
        }
    }

    private static int crc(byte[] name, byte[] data, int length) {
        var crc = new CRC32C();
        crc.update(ByteBuffer.allocate(Integer.BYTES).putInt(length).flip());
        crc.update(name);
        crc.update(data);
        return (int) crc.getValue();
    }

    private void fail(IOException e) {
        log.warn("The code searched is no longer kept on disk: {}", e.toString());
        close();
    }

    @Override
    public synchronized void close() {
        if (file != null) closeQuietly(file);
        file = null;
    }

    private static void closeQuietly(RandomAccessFile file) {
        try {
            file.close();
        } catch (IOException e) {
            log.debug("Closing the code kept on disk", e);
        }
    }
}
