package forja.adapter;

import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * What a trace supposes of the functions it does not look into (ADR-0006): those of Android and
 * Java, whose code is not in the APK, and those of well known libraries, which may be. The value is
 * seen going in; whether it comes out, in what the function returns or inside the object it is
 * called on, is a guess from the names and types here, so the trace marks it as possible.
 */
final class LibraryModel {

    private LibraryModel() {}

    /** Packages of well known libraries, bundled in APKs with their names kept. */
    private static final List<String> LIBRARIES =
            List.of(
                    "Landroid/support/",
                    "Landroidx/",
                    "Lcom/airbnb/lottie/",
                    "Lcom/bumptech/glide/",
                    "Lcom/facebook/react/",
                    "Lcom/fasterxml/jackson/",
                    "Lcom/google/android/exoplayer2/",
                    "Lcom/google/android/gms/",
                    "Lcom/google/android/material/",
                    "Lcom/google/common/",
                    "Lcom/google/crypto/tink/",
                    "Lcom/google/firebase/",
                    "Lcom/google/gson/",
                    "Lcom/google/protobuf/",
                    "Lcom/google/zxing/",
                    "Lcom/squareup/",
                    "Ldagger/",
                    "Lio/reactivex/",
                    "Lio/realm/",
                    "Ljavax/",
                    "Lkotlin/",
                    "Lkotlinx/",
                    "Lokhttp3/",
                    "Lokio/",
                    "Lorg/apache/",
                    "Lorg/bouncycastle/",
                    "Lorg/intellij/",
                    "Lorg/jetbrains/",
                    "Lorg/jsoup/",
                    "Lorg/reactivestreams/",
                    "Lorg/slf4j/",
                    "Lretrofit2/",
                    "Ltimber/");

    /** Types that are the value itself in another shape, or that hold values. */
    private static final List<String> VALUES =
            List.of(
                    "Ljava/lang/String",
                    "Ljava/lang/CharSequence;",
                    "Ljava/lang/Object;",
                    "Ljava/lang/Integer;",
                    "Ljava/lang/Long;",
                    "Ljava/lang/Short;",
                    "Ljava/lang/Byte;",
                    "Ljava/lang/Character;",
                    "Ljava/lang/Float;",
                    "Ljava/lang/Double;",
                    "Ljava/lang/Number;",
                    "Ljava/lang/Iterable;",
                    "Ljava/lang/ref/",
                    "Ljava/math/",
                    "Ljava/net/UR",
                    "Ljava/nio/",
                    "Ljava/security/",
                    "Ljavax/crypto/",
                    "Lorg/json/",
                    "Lkotlin/Pair;",
                    "Lkotlin/Triple;",
                    "Lkotlin/sequences/",
                    "Landroid/net/Uri");

    /** Types that hold what is put in them: what is read from them may be the value. */
    private static final List<String> CONTAINERS =
            List.of(
                    "Ljava/util/",
                    "Ljava/lang/StringBu",
                    "Ljava/lang/ThreadLocal;",
                    "Ljava/io/ByteArray",
                    "Ljava/io/Data",
                    "Ljava/io/Buffered",
                    "Ljava/io/Object",
                    "Ljava/io/String",
                    "Ljava/io/PrintWriter;",
                    "Landroid/content/ContentValues;",
                    "Landroid/content/Intent;",
                    "Landroid/content/SharedPreferences",
                    "Landroid/os/BaseBundle;",
                    "Landroid/os/Bundle;",
                    "Landroid/os/Message;",
                    "Landroid/os/Parcel;",
                    "Landroid/os/PersistableBundle;",
                    "Landroid/util/ArrayMap;",
                    "Landroid/util/ArraySet;",
                    "Landroid/util/LongSparseArray;",
                    "Landroid/util/LruCache;",
                    "Landroid/util/Pair;",
                    "Landroid/util/SparseArray;",
                    "Landroidx/collection/",
                    "Landroidx/lifecycle/MutableLiveData;",
                    "Landroidx/lifecycle/LiveData;",
                    "Lkotlin/collections/",
                    "Lorg/json/",
                    "Ljava/nio/",
                    "Ljava/security/MessageDigest;",
                    "Ljava/security/Signature;",
                    "Ljavax/crypto/Cipher;",
                    "Ljavax/crypto/Mac;",
                    "Landroid/net/Uri$Builder;");

    /** The beginnings of the names of functions that put their arguments in the object. */
    private static final List<String> STORING =
            List.of(
                    "<init>",
                    "add",
                    "put",
                    "set",
                    "append",
                    "insert",
                    "push",
                    "offer",
                    "write",
                    "update",
                    "accumulate",
                    "replace",
                    "post",
                    "wrap");

    /** Functions whose result says something about the value, but is not it. */
    private static final Set<String> ABOUT =
            Set.of(
                    "length",
                    "size",
                    "hashCode",
                    "indexOf",
                    "lastIndexOf",
                    "compareTo",
                    "compareToIgnoreCase",
                    "compare",
                    "codePointCount",
                    "capacity",
                    "position",
                    "remaining",
                    "limit",
                    "available",
                    "describeContents",
                    "dataSize",
                    "getClass");

    /** Whether {@code type} is a class of a library that comes with the APK. */
    static boolean isLibrary(String type) {
        for (String p : LIBRARIES) if (type.startsWith(p)) return true;
        return false;
    }

    /** Primitives in an object. */
    private static final Set<String> BOXES =
            Set.of(
                    "Ljava/lang/Integer;",
                    "Ljava/lang/Long;",
                    "Ljava/lang/Short;",
                    "Ljava/lang/Byte;",
                    "Ljava/lang/Character;",
                    "Ljava/lang/Float;",
                    "Ljava/lang/Double;",
                    "Ljava/lang/Boolean;",
                    "Ljava/lang/Number;");

    /** Whether {@code call} runs a function chosen at run time by its name. */
    static boolean reflective(MethodCode.Ref call) {
        return switch (call.owner()) {
            case "Ljava/lang/reflect/Method;" -> call.name().equals("invoke");
            case "Ljava/lang/reflect/Constructor;", "Ljava/lang/Class;" ->
                    call.name().equals("newInstance");
            case "Ljava/lang/reflect/Field;" -> call.name().startsWith("set");
            case "Ljava/lang/invoke/MethodHandle;" -> call.name().startsWith("invoke");
            default -> false;
        };
    }

    /**
     * Whether {@code call} returns its argument {@code arg}, no guess: a number in its object or
     * out of it, and the checks that return what they check.
     */
    static boolean returnsSame(MethodCode.Ref call, boolean isStatic, int arg) {
        if (arg != 0) return false;
        if (BOXES.contains(call.owner())) {
            return isStatic
                    ? call.name().equals("valueOf")
                            && call.args().size() == 1
                            && call.args().getFirst().length() == 1
                    : call.args().isEmpty() && call.name().endsWith("Value");
        }
        if (call.owner().equals("Ljava/lang/String;")) {
            return !isStatic && call.name().equals("toString");
        }
        return isStatic
                && call.owner().equals("Ljava/util/Objects;")
                && call.name().startsWith("requireNonNull");
    }

    /**
     * Whether what {@code call} returns may be the value, or be made from it, when the value is its
     * argument {@code arg} (0 is the object it is called on, unless static).
     */
    static boolean returnsIt(MethodCode.Ref call, boolean isStatic, int arg) {
        if (ABOUT.contains(call.name()) || !value(call.type())) return false;
        if (call.owner().equals("Landroid/util/Log;")) return false;
        String receiver = isStatic ? null : call.owner();
        if (receiver != null && arg == 0) return value(receiver);
        // map.get(key) returns something else; "a".concat(b) or cipher.doFinal(b), what it is
        // given.
        if (receiver != null && container(receiver) && !crypto(receiver)) {
            return call.type().equals(receiver); // append and the like return their object
        }
        return value(call.args().get(isStatic ? arg : arg - 1));
    }

    /**
     * Whether {@code call} may leave its argument {@code arg} inside the object it is called on.
     */
    static boolean keepsIt(MethodCode.Ref call, boolean isStatic, int arg) {
        if (isStatic || arg == 0) return false;
        boolean made = call.name().equals("<init>");
        String type = call.args().get(arg - 1);
        if (made && value(type) && !type.equals("Ljava/lang/Object;")) return true;
        if (!container(call.owner())) return false;
        for (String p : STORING) if (call.name().startsWith(p)) return true;
        return false;
    }

    /** Whether {@code call} puts its arguments in the object and gives nothing of it back. */
    static boolean onlyKeeps(MethodCode.Ref call, boolean isStatic) {
        if (isStatic || returnsIt(call, false, 0)) return false;
        for (int a = 1; a <= call.args().size(); a++) if (keepsIt(call, false, a)) return true;
        return false;
    }

    /** The names of functions that take a callback for it not to be called any more. */
    private static final Pattern FORGETS =
            Pattern.compile("unregister.*|remove.*(Listener|Callbacks?|Observer|Receiver|Watcher)");

    /** Whether {@code call} takes a callback only to forget it. */
    static boolean forgets(MethodCode.Ref call) {
        return FORGETS.matcher(call.name()).matches();
    }

    private static boolean crypto(String type) {
        return type.startsWith("Ljavax/crypto/") || type.startsWith("Ljava/security/");
    }

    static boolean container(String type) {
        if (type.startsWith("[")) return true;
        for (String p : CONTAINERS) if (type.startsWith(p)) return true;
        return false;
    }

    /** Types to be called back among those that hold values, by the beginning of their names. */
    private static final List<String> CALLED =
            List.of(
                    "Ljava/util/function/",
                    "Ljava/util/Comparator;",
                    "Ljava/util/EventListener;",
                    "Ljava/util/Observer;",
                    "Ljava/util/TimerTask;",
                    "Ljava/util/concurrent/Callable;",
                    "Ljava/util/concurrent/Flow$",
                    "Landroid/content/SharedPreferences$On");

    /** Whether {@code type} is a value or holds them: a List is not there to be called back. */
    static boolean holds(String type) {
        for (String p : CALLED) if (type.startsWith(p)) return false;
        return value(type);
    }

    private static boolean value(String type) {
        if (type.equals("V") || type.equals("Z")) return false;
        if (type.length() == 1 || type.startsWith("[")) return true;
        for (String p : VALUES) if (type.startsWith(p)) return true;
        return container(type);
    }
}
