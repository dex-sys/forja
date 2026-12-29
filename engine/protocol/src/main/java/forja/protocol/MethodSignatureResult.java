package forja.protocol;

import java.util.List;

/**
 * Answer of {@code method/signature}: a method as a Frida script names it (S3-06). Names are the
 * APK's own, never renamed ones.
 *
 * @param className as {@code Java.use} takes it: {@code com.a.B$C}
 * @param name as the dex file has it: a constructor is {@code <init>}
 * @param params types as {@code .overload} takes them: {@code int}, {@code java.lang.String},
 *     {@code [B}, {@code [Ljava.lang.String;}
 * @param returns the same, or {@code void}
 * @param isGeneric whether the dex file keeps its generic signature: of a parameter {@code T} of a
 *     constructor, Frida then says {@code java.lang.Object} and not its erased type
 * @param hiddenParams whether it is a constructor whose generic signature leaves out some of its
 *     parameters: Frida reads them there, so it would take each for another
 * @param overloads how many methods of that name the class declares, this one included, and those
 *     Frida keeps under the same one ({@code $x} and {@code _$x})
 * @param sameParams whether another of them takes the same parameters and returns something else,
 *     so {@code .overload} cannot tell them apart
 */
public record MethodSignatureResult(
        String methodId,
        String className,
        String name,
        List<String> params,
        String returns,
        boolean isStatic,
        boolean isAbstract,
        boolean isNative,
        boolean isConstructor,
        boolean isStaticInit,
        boolean isGeneric,
        boolean hiddenParams,
        int overloads,
        boolean sameParams) {}
