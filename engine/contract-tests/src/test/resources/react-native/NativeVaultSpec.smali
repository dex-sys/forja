# What React Native generates for a module: the annotation is here, not on the app's own class.
.class public abstract Lcom/forja/rn/NativeVaultSpec;
.super Lcom/facebook/react/bridge/ReactContextBaseJavaModule;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/facebook/react/bridge/ReactContextBaseJavaModule;-><init>()V
    return-void
.end method

.method public abstract openSafe(Ljava/lang/String;)V
    .annotation runtime Lcom/facebook/react/bridge/ReactMethod;
    .end annotation
.end method
