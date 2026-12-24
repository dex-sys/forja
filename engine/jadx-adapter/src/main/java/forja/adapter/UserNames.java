package forja.adapter;

import jadx.core.dex.info.FieldInfo;
import jadx.core.dex.info.MethodInfo;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The names the user gave that jadx has to be given again as it decompiles (S3-01). Written with
 * nothing decompiling, read by {@link UserNamesPass}.
 */
final class UserNames {
    final Map<FieldInfo, String> fields = new ConcurrentHashMap<>();
    final Map<MethodInfo, String> methods = new ConcurrentHashMap<>();

    /** Variables, by method id and their place in it. */
    final Map<String, Map<VarIds.Key, String>> variables = new ConcurrentHashMap<>();
}
