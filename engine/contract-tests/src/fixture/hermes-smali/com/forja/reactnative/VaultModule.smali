# A native module: where JavaScript calls Java, and the three ways Java calls JavaScript (S3-14).
.class public Lcom/forja/reactnative/VaultModule;
.super Lcom/facebook/react/bridge/ReactContextBaseJavaModule;

.field private events:Lcom/forja/reactnative/VaultEvents;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/facebook/react/bridge/ReactContextBaseJavaModule;-><init>()V
    return-void
.end method

.method public openVault(Ljava/lang/String;)V
    .registers 2
    .annotation runtime Lcom/facebook/react/bridge/ReactMethod;
    .end annotation
    invoke-virtual {p0, p1}, Lcom/forja/reactnative/VaultModule;->lock(Ljava/lang/String;)V
    return-void
.end method

.method public echo(Lcom/facebook/react/modules/core/DeviceEventManagerModule$RCTDeviceEventEmitter;Ljava/lang/String;)V
    .registers 4
    .annotation runtime Lcom/facebook/react/bridge/ReactMethod;
        isBlockingSynchronousMethod = true
    .end annotation
    const-string v0, "vaultOpened"
    invoke-interface {p1, v0, p2}, Lcom/facebook/react/modules/core/DeviceEventManagerModule$RCTDeviceEventEmitter;->emit(Ljava/lang/String;Ljava/lang/Object;)V
    return-void
.end method

.method public lock(Ljava/lang/String;)V
    .registers 3
    iget-object v0, p0, Lcom/forja/reactnative/VaultModule;->events:Lcom/forja/reactnative/VaultEvents;
    invoke-interface {v0, p1}, Lcom/forja/reactnative/VaultEvents;->locked(Ljava/lang/String;)V
    return-void
.end method

.method public refresh(Lcom/facebook/react/bridge/CatalystInstance;)V
    .registers 5
    const-string v0, "Vault"
    const-string v1, "refresh"
    const/4 v2, 0x0
    invoke-interface {p1, v0, v1, v2}, Lcom/facebook/react/bridge/CatalystInstance;->callFunction(Ljava/lang/String;Ljava/lang/String;Lcom/facebook/react/bridge/NativeArray;)V
    return-void
.end method

# Neither: it names the bridge, and asks it nothing of JavaScript.
.method public getName(Lcom/facebook/react/bridge/CatalystInstance;)Ljava/lang/String;
    .registers 3
    .annotation runtime Ljava/lang/Deprecated;
    .end annotation
    invoke-interface {p1}, Lcom/facebook/react/bridge/CatalystInstance;->destroy()V
    const-string v0, "Vault"
    return-object v0
.end method
