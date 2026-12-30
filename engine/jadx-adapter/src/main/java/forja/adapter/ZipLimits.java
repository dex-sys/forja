package forja.adapter;

import jadx.zip.IZipEntry;
import jadx.zip.security.JadxZipSecurity;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * jadx's rules for the entries of a ZIP, and one more (#240): that the sizes an entry says can be
 * true. jadx makes room for them before it reads anything.
 */
final class ZipLimits extends JadxZipSecurity {
    private static final Logger log = LoggerFactory.getLogger(ZipLimits.class);

    /** What a byte of deflate can become at most (zlib's documentation). */
    private static final long MOST = 1_032;

    private static final long SMALL = 1_024;

    private final Consumer<String> refused;

    /** Tells {@code refused} the name of each entry that is not to be read. */
    ZipLimits(Consumer<String> refused) {
        this.refused = refused;
    }

    @Override
    public boolean isValidEntry(IZipEntry entry) {
        if (super.isValidEntry(entry) && possible(entry)) return true;
        refused.accept(entry.getName());
        return false;
    }

    private static boolean possible(IZipEntry entry) {
        long file = entry.getZipFile().length();
        long packed = entry.getCompressedSize();
        long whole = entry.getUncompressedSize();
        // In an entry that is not compressed the two are the same, or jadx would read what follows.
        boolean stored =
                entry instanceof jadx.zip.parser.JadxZipEntry e && e.getCompressMethod() != 8;
        if (packed <= file && whole <= (stored ? file : packed * MOST + SMALL)) return true;
        log.warn("Left out {}: it cannot be of the size that it says", entry);
        return false;
    }
}
