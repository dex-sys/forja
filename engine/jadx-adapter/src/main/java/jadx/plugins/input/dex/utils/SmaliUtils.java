package jadx.plugins.input.dex.utils;

import com.android.tools.smali.baksmali.Adaptors.ClassDefinition;
import com.android.tools.smali.baksmali.BaksmaliOptions;
import com.android.tools.smali.baksmali.formatter.BaksmaliWriter;
import com.android.tools.smali.dexlib2.dexbacked.DexBackedClassDef;
import com.android.tools.smali.dexlib2.dexbacked.DexBackedDexFile;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * jadx 1.5.6's own class (Apache License 2.0, Copyright Skylot), changed by Forja (#240) and loaded
 * in its place (ADR-0005): the smali is cut when it goes past a limit. A long string is written
 * whole each time it is used, so a small DEX can have more smali than there is memory.
 */
public class SmaliUtils {
    private static final Logger LOG = LoggerFactory.getLogger(SmaliUtils.class);

    /**
     * The most characters of the smali of a class, with those inside it: a part of the memory, and
     * never more than this.
     */
    static final long MAX_SMALI = Math.min(16_000_000, Runtime.getRuntime().maxMemory() / 64);

    private static final String CUT = "# Forja: the rest is left out, this smali is too large\n";

    /** What may still be written, while jadx joins the smali of many classes. */
    private static final ThreadLocal<long[]> LEFT = new ThreadLocal<>();

    /** Has all the smali that {@code writing} asks for share one limit. */
    public static <T> T together(Supplier<T> writing) {
        LEFT.set(new long[] {MAX_SMALI});
        try {
            return writing.get();
        } finally {
            LEFT.remove();
        }
    }

    public static String getSmaliCode(byte[] dexBuf, int clsDefOffset) {
        long[] shared = LEFT.get();
        long[] left = shared == null ? new long[] {MAX_SMALI} : shared;
        if (left[0] <= 0) return CUT;
        var out = new Limited(left);
        try {
            var dex = new DexBackedDexFile(null, dexBuf);
            var cls =
                    new ClassDefinition(
                            new BaksmaliOptions(), new DexBackedClassDef(dex, clsDefOffset, 0));
            cls.writeTo(new BaksmaliWriter(out));
        } catch (TooLongException e) {
            left[0] = 0;
            return out + "\n\n" + CUT;
        } catch (Exception e) {
            LOG.error("Error generating smali", e);
            var said = new StringWriter();
            e.printStackTrace(new PrintWriter(said, true));
            return out
                    + "Error generating smali code: "
                    + e.getMessage()
                    + System.lineSeparator()
                    + said;
        }
        return out.toString();
    }

    private static final class TooLongException extends RuntimeException {
        private static final long serialVersionUID = 1L;

        TooLongException() {
            super("The smali is too large", null, false, false);
        }
    }

    private static final class Limited extends StringWriter {
        private final long[] left;

        Limited(long[] left) {
            this.left = left;
        }

        private void room(int more) {
            left[0] -= more;
            if (left[0] < 0) throw new TooLongException();
        }

        @Override
        public void write(int c) {
            room(1);
            super.write(c);
        }

        @Override
        public void write(char[] text, int off, int len) {
            room(len);
            super.write(text, off, len);
        }

        @Override
        public void write(String text) {
            room(text.length());
            super.write(text);
        }

        @Override
        public void write(String text, int off, int len) {
            room(len);
            super.write(text, off, len);
        }
    }
}
