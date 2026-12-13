package forja.server;

import forja.adapter.InputException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.AccessDeniedException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** Size and SHA-256 of an input file, read in chunks so that a cancellation is noticed. */
record FileFacts(String name, long sizeBytes, String sha256) {

    private static final int CHUNK = 1 << 20;

    static FileFacts read(Path path, Tasks.TaskContext ctx) throws InputException {
        String name = path.getFileName().toString();
        if (Files.isDirectory(path)) throw new InputException(name + " is a folder, not a file.");
        if (!Files.exists(path)) throw new InputException("File not found: " + name);
        // A device or a FIFO would be hashed forever, or block in read() for good.
        if (!Files.isRegularFile(path)) {
            throw new InputException(name + " is not a regular file.");
        }
        try (InputStream in = Files.newInputStream(path)) {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[CHUNK];
            long size = 0;
            for (int n; (n = in.read(buf)) > 0; ) {
                sha.update(buf, 0, n);
                size += n;
                ctx.checkCancelled();
            }
            return new FileFacts(name, size, HexFormat.of().formatHex(sha.digest()));
        } catch (NoSuchFileException e) {
            throw new InputException("File not found: " + name, e);
        } catch (AccessDeniedException e) {
            throw new InputException("Cannot read " + name + ": access denied.", e);
        } catch (IOException e) {
            throw new InputException("Cannot read " + name + ": " + e.getMessage(), e);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every JDK has SHA-256", e);
        }
    }
}
