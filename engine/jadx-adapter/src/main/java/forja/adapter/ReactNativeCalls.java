package forja.adapter;

import forja.adapter.MethodCode.Ref;
import jadx.api.plugins.input.data.attributes.JadxAttrType;
import jadx.core.dex.attributes.AType;
import jadx.core.dex.attributes.nodes.MethodOverrideAttr;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.IMethodDetails;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Set;

/** Where Java passes to JavaScript and back in a React Native app (S3-14). */
final class ReactNativeCalls {

    private static final String BRIDGE = "Lcom/facebook/react/bridge/";
    private static final String REACT_METHOD = BRIDGE + "ReactMethod;";
    private static final String JS_MODULE = BRIDGE + "JavaScriptModule;";
    private static final String EMITTER =
            "Lcom/facebook/react/modules/core/DeviceEventManagerModule$RCTDeviceEventEmitter;";

    /** What runs the JavaScript, with the bridge and without it (React Native's new design). */
    private static final Set<String> INSTANCES =
            Set.of(
                    BRIDGE + "CatalystInstance;",
                    BRIDGE + "CatalystInstanceImpl;",
                    "Lcom/facebook/react/runtime/ReactInstance;",
                    "Lcom/facebook/react/runtime/ReactHostImpl;");

    private static final String CONTEXT = BRIDGE + "ReactContext;";

    private static final Set<String> CONTEXTS =
            Set.of(
                    CONTEXT,
                    BRIDGE + "ReactApplicationContext;",
                    "Lcom/facebook/react/uimanager/ThemedReactContext;");

    private ReactNativeCalls() {}

    /**
     * Whether JavaScript may call it: only the annotation says so, on the function or on one it
     * overrides. The modules React Native generates have it on the abstract one ({@code
     * NativeVaultSpec.openVault}), and the app's own class only answers it.
     */
    static boolean fromJavaScript(MethodNode mth) {
        var seen = new HashSet<MethodNode>();
        var todo = new ArrayDeque<MethodNode>();
        todo.add(mth);
        while (!todo.isEmpty()) {
            MethodNode m = todo.poll();
            if (!seen.add(m)) continue;
            var annotations = m.get(JadxAttrType.ANNOTATION_LIST);
            if (annotations != null && annotations.get(REACT_METHOD) != null) return true;
            MethodOverrideAttr overrides = m.get(AType.METHOD_OVERRIDE);
            if (overrides == null) continue;
            for (IMethodDetails base : overrides.getOverrideList()) {
                if (base instanceof MethodNode node) todo.add(node);
            }
        }
        return false;
    }

    /**
     * Whether a call runs JavaScript: to a method of an interface that extends {@code
     * JavaScriptModule}, which JavaScript answers, or to React Native's own ways in, known by their
     * names if the APK does not hold them.
     */
    static boolean toJavaScript(Ref call, TraceCode code) {
        switch (call.name()) {
            case "callFunction", "callFunctionOnModule" -> {
                if (INSTANCES.contains(call.owner())) return true;
            }
            case "emitDeviceEvent" -> {
                if (CONTEXTS.contains(call.owner())) return true;
                ClassNode owner = code.classOf(call.owner());
                if (owner != null && code.under(CONTEXT).contains(owner)) return true;
            }
            default -> {}
        }
        switch (call.owner()) {
            case EMITTER -> {
                return call.name().equals("emit");
            }
            default -> {
                ClassNode owner = code.classOf(call.owner());
                return owner != null
                        && owner.getAccessFlags().isInterface()
                        && code.under(JS_MODULE).contains(owner);
            }
        }
    }
}
