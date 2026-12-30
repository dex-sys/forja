package jadx.plugins.input.dex.sections;

import jadx.api.plugins.input.data.ICallSite;
import jadx.api.plugins.input.data.IFieldRef;
import jadx.api.plugins.input.data.IMethodHandle;
import jadx.api.plugins.input.data.MethodHandleType;
import jadx.api.plugins.input.data.impl.CallSite;
import jadx.api.plugins.input.data.impl.FieldRefHandle;
import jadx.api.plugins.input.data.impl.MethodRefHandle;
import jadx.plugins.input.dex.DexException;
import jadx.plugins.input.dex.DexReader;
import jadx.plugins.input.dex.sections.annotations.EncodedValueParser;
import jadx.plugins.input.dex.utils.Leb128;
import java.lang.ref.SoftReference;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;
import java.util.concurrent.ConcurrentHashMap;
import org.jetbrains.annotations.Nullable;

/**
 * jadx 1.5.6's own class (Apache License 2.0, Copyright Skylot), changed by Forja (#240) and loaded
 * in its place (ADR-0005): it never makes room for more than there is in the file, whatever the
 * file says, and a very long string is read once and cut. The changes are marked.
 */
@SuppressWarnings("all")
public class SectionReader {
    /** Changed: the longest string given whole. */
    public static final int MAX_STRING = 1_000_000;

    /** Changed: from this length, all that name a string share it. */
    private static final int SHARED = 10_000;

    private static final Map<DexReader, Map<Integer, SoftReference<String>>> LONG =
            Collections.synchronizedMap(new WeakHashMap<>());

    private final ByteBuffer buf;
    private final DexReader dexReader;
    private int offset;

    public SectionReader(DexReader dexReader, int off) {
        this.dexReader = dexReader;
        this.offset = off;
        this.buf = duplicate(dexReader.getBuf(), off);
    }

    private SectionReader(SectionReader sectionReader, int off) {
        this(sectionReader.dexReader, off);
    }

    public SectionReader copy() {
        return new SectionReader(this, this.offset);
    }

    public SectionReader copy(int off) {
        return new SectionReader(this, off);
    }

    public byte[] getByteCode(int start, int len) {
        int pos = this.buf.position();
        this.buf.position(start);
        byte[] bytes = readByteArray(len);
        this.buf.position(pos);
        return bytes;
    }

    private static ByteBuffer duplicate(ByteBuffer baseBuffer, int off) {
        ByteBuffer dupBuf = baseBuffer.duplicate();
        dupBuf.order(ByteOrder.LITTLE_ENDIAN);
        dupBuf.position(off);
        return dupBuf;
    }

    public void setOffset(int offset) {
        this.offset = offset;
    }

    public int getOffset() {
        return this.offset;
    }

    public void shiftOffset(int shift) {
        this.offset += shift;
    }

    public SectionReader pos(int pos) {
        this.buf.position(this.offset + pos);
        return this;
    }

    public SectionReader absPos(int pos) {
        this.buf.position(pos);
        return this;
    }

    public int getAbsPos() {
        return this.buf.position();
    }

    public void skip(int skip) {
        int pos = this.buf.position();
        this.buf.position(pos + skip);
    }

    public int readInt() {
        return this.buf.getInt();
    }

    public long readLong() {
        return this.buf.getLong();
    }

    public byte readByte() {
        return this.buf.get();
    }

    public int readUByte() {
        return this.buf.get() & 255;
    }

    public int readUShort() {
        return this.buf.getShort() & 65535;
    }

    public int readShort() {
        return this.buf.getShort();
    }

    public byte[] readByteArray(int len) {
        room(len, 1); // changed
        byte[] arr = new byte[len];
        this.buf.get(arr);
        return arr;
    }

    public int[] readUShortArray(int size) {
        room(size, 2); // changed
        int[] arr = new int[size];
        for (int i = 0; i < size; i++) {
            arr[i] = readUShort();
        }
        return arr;
    }

    public String readString(int len) {
        return new String(readByteArray(len), StandardCharsets.US_ASCII);
    }

    private List<String> readTypeListAt(int paramsOff) {
        if (paramsOff == 0) {
            return Collections.emptyList();
        }
        return absPos(paramsOff).readTypeList();
    }

    public List<String> readTypeList() {
        int size = readInt();
        if (size == 0) {
            return Collections.emptyList();
        }
        int[] typeIds = readUShortArray(size);
        List<String> types = new ArrayList<>(size);
        for (int typeId : typeIds) {
            types.add(getType(typeId));
        }
        return types;
    }

    @Nullable
    public String getType(int idx) {
        if (idx == -1) {
            return null;
        }
        int typeIdsOff = this.dexReader.getHeader().getTypeIdsOff();
        absPos(typeIdsOff + (idx * 4));
        int strIdx = readInt();
        return getString(strIdx);
    }

    @Nullable
    public String getString(int idx) {
        if (idx == -1) {
            return null;
        }
        int stringIdsOff = this.dexReader.getHeader().getStringIdsOff();
        absPos(stringIdsOff + (idx * 4));
        int strOff = readInt();
        absPos(strOff);
        return text(strOff); // changed
    }

    /** Changed: new. */
    private void room(int count, int each) {
        if (count < 0 || (long) count * each > this.buf.remaining()) {
            throw new DexException("It says that there is more than fits: " + count);
        }
    }

    /**
     * Changed: new, in place of {@code MUtf8.decode}, which makes room for the length that the file
     * says.
     */
    private String text(int off) {
        readUleb128();
        int start = this.buf.position();
        int chars = count(SHARED);
        if (chars < SHARED) return decode(start, chars);
        Map<Integer, SoftReference<String>> known =
                LONG.computeIfAbsent(this.dexReader, r -> new ConcurrentHashMap<>());
        SoftReference<String> before = known.get(off);
        String same = before == null ? null : before.get();
        if (same != null) return same;
        this.buf.position(start);
        chars = count(MAX_STRING + 1);
        String read = decode(start, Math.min(chars, MAX_STRING));
        if (chars > MAX_STRING) read += "… (Forja cut this text: it is longer)";
        known.put(off, new SoftReference<>(read));
        return read;
    }

    /** Changed: new. The characters from here to the end of the string, up to {@code most}. */
    private int count(int most) {
        int chars = 0;
        while (chars < most) {
            int b = readUByte();
            if (b == 0) break;
            if ((b & 0xc0) != 0x80) chars++;
        }
        return chars;
    }

    private String decode(int start, int count) {
        this.buf.position(start);
        char[] out = new char[count];
        for (int i = 0; i < count; i++) {
            int a = readUByte();
            if (a < 0x80) {
                out[i] = (char) a;
            } else if ((a & 0xe0) == 0xc0) {
                out[i] = (char) ((a & 0x1f) << 6 | next());
            } else if ((a & 0xf0) == 0xe0) {
                int b = next();
                out[i] = (char) ((a & 0xf) << 12 | b << 6 | next());
            } else {
                throw new DexException("Bad byte");
            }
        }
        return new String(out);
    }

    private int next() {
        int b = readUByte();
        if ((b & 0xc0) != 0x80) throw new DexException("Bad byte in a character");
        return b & 0x3f;
    }

    public IFieldRef getFieldRef(int idx) {
        DexFieldData fieldData = new DexFieldData(null);
        int clsTypeIdx = fillFieldData(fieldData, idx);
        fieldData.setParentClassType(getType(clsTypeIdx));
        return fieldData;
    }

    public int fillFieldData(DexFieldData fieldData, int idx) {
        int fieldIdsOff = this.dexReader.getHeader().getFieldIdsOff();
        absPos(fieldIdsOff + (idx * 8));
        int classTypeIdx = readUShort();
        int typeIdx = readUShort();
        int nameIdx = readInt();
        fieldData.setType(getType(typeIdx));
        fieldData.setName(getString(nameIdx));
        return classTypeIdx;
    }

    public DexMethodRef getMethodRef(int idx) {
        DexMethodRef methodRef = new DexMethodRef();
        initMethodRef(idx, methodRef);
        return methodRef;
    }

    public ICallSite getCallSite(int idx, SectionReader ext) {
        int callSiteOff = this.dexReader.getHeader().getCallSiteOff();
        absPos(callSiteOff + (idx * 4));
        absPos(readInt());
        return new CallSite(EncodedValueParser.parseEncodedArray(this, ext));
    }

    public IMethodHandle getMethodHandle(int idx) {
        int methodHandleOff = this.dexReader.getHeader().getMethodHandleOff();
        absPos(methodHandleOff + (idx * 8));
        MethodHandleType handleType = getMethodHandleType(readUShort());
        skip(2);
        int refId = readUShort();
        if (handleType.isField()) {
            return new FieldRefHandle(handleType, getFieldRef(refId));
        }
        return new MethodRefHandle(handleType, getMethodRef(refId));
    }

    private MethodHandleType getMethodHandleType(int type) {
        switch (type) {
            case 0:
                return MethodHandleType.STATIC_PUT;
            case 1:
                return MethodHandleType.STATIC_GET;
            case 2:
                return MethodHandleType.INSTANCE_PUT;
            case 3:
                return MethodHandleType.INSTANCE_GET;
            case 4:
                return MethodHandleType.INVOKE_STATIC;
            case 5:
                return MethodHandleType.INVOKE_INSTANCE;
            case 6:
                return MethodHandleType.INVOKE_CONSTRUCTOR;
            case 7:
                return MethodHandleType.INVOKE_DIRECT;
            case 8:
                return MethodHandleType.INVOKE_INTERFACE;
            default:
                throw new IllegalArgumentException(
                        "Unknown method handle type: 0x" + Integer.toHexString(type));
        }
    }

    public void initMethodRef(int idx, DexMethodRef methodRef) {
        methodRef.initUniqId(this.dexReader, idx);
        methodRef.setDexIdx(idx);
        methodRef.setSectionReader(this);
    }

    public void loadMethodRef(DexMethodRef methodRef, int idx) {
        DexHeader header = this.dexReader.getHeader();
        int methodIdsOff = header.getMethodIdsOff();
        absPos(methodIdsOff + (idx * 8));
        int classTypeIdx = readUShort();
        int protoIdx = readUShort();
        int nameIdx = readInt();
        int protoIdsOff = header.getProtoIdsOff();
        absPos(protoIdsOff + (protoIdx * 12));
        skip(4);
        int returnTypeIdx = readInt();
        int paramsOff = readInt();
        List<String> argTypes = readTypeListAt(paramsOff);
        methodRef.setParentClassType(getType(classTypeIdx));
        methodRef.setName(getString(nameIdx));
        methodRef.setReturnType(getType(returnTypeIdx));
        methodRef.setArgTypes(argTypes);
    }

    public DexMethodProto getMethodProto(int idx) {
        int protoIdsOff = this.dexReader.getHeader().getProtoIdsOff();
        absPos(protoIdsOff + (idx * 12));
        skip(4);
        int returnTypeIdx = readInt();
        int paramsOff = readInt();
        return new DexMethodProto(readTypeListAt(paramsOff), getType(returnTypeIdx));
    }

    public List<String> getMethodParamTypes(int idx) {
        DexHeader header = this.dexReader.getHeader();
        int methodIdsOff = header.getMethodIdsOff();
        absPos(methodIdsOff + (idx * 8) + 2);
        int protoIdx = readUShort();
        int protoIdsOff = header.getProtoIdsOff();
        absPos(protoIdsOff + (protoIdx * 12) + 8);
        int paramsOff = readInt();
        if (paramsOff == 0) {
            return Collections.emptyList();
        }
        return absPos(paramsOff).readTypeList();
    }

    public DexReader getDexReader() {
        return this.dexReader;
    }

    public int readUleb128() {
        return Leb128.readUnsignedLeb128(this);
    }

    public int readUleb128p1() {
        return Leb128.readUnsignedLeb128(this) - 1;
    }

    public int readSleb128() {
        return Leb128.readSignedLeb128(this);
    }

    public int size() {
        return this.buf.capacity();
    }

    public String toString() {
        return "SectionReader{buf=" + String.valueOf(this.buf) + ", offset=" + this.offset + "}";
    }
}
