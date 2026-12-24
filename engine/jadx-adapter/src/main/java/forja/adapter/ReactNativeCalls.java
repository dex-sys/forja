package forja.adapter;

import forja.adapter.MethodCode.Ref;
import jadx.api.plugins.input.data.attributes.JadxAttrType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.MethodNode;

/** Where Java passes to JavaScript and back in a React Native app (S3-14). */
final class ReactNativeCalls {

    private static final String BRIDGE = "Lcom/facebook/react/bridge/";
    private static final String REACT_METHOD = BRIDGE + "ReactMethod;";
    private static final String JS_MODULE = BRIDGE + "JavaScriptModule;";
    private static final String EMITTER =
            "Lcom/facebook/react/modules/core/DeviceEventManagerModule$RCTDeviceEventEmitter;";

    private ReactNativeCalls() {}

    /** Whether JavaScript may call it: only the annotation says so. */
    static boolean fromJavaScript(MethodNode mth) {
        var annotations = mth.get(JadxAttrType.ANNOTATION_LIST);
        return annotations != null && annotations.get(REACT_METHOD) != null;
    }

    /**
     * Whether a call runs JavaScript: to a method of an interface that extends {@code
     * JavaScriptModule}, which JavaScript answers, or to React Native's own ways in, known by their
     * names if the APK does not hold them.
     */
    static boolean toJavaScript(Ref call, TraceCode code) {
        switch (call.owner()) {
            case BRIDGE + "CatalystInstance;",
                    BRIDGE + "CatalystInstanceImpl;",
                    BRIDGE + "ReactInstance;",
                    "Lcom/facebook/react/runtime/ReactInstance;" -> {
                return call.name().equals("callFunction");
            }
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
