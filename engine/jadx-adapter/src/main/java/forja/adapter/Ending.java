package forja.adapter;

import java.io.EOFException;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * A stream that ends (#240). jadx's parser of tables takes the end of the file for one more thing
 * it does not know, and goes on until where the file says that it ends: 2 GB later.
 */
final class Ending extends FilterInputStream {
    private static final int TIMES = 8;

    private int ends;

    Ending(InputStream in) {
        super(in);
    }

    private int end(int read) throws IOException {
        if (read < 0 && ++ends > TIMES) throw new EOFException("The file ends before it says");
        return read;
    }

    @Override
    public int read() throws IOException {
        return end(super.read());
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
        return end(super.read(b, off, len));
    }
}
