# The ways to JavaScript of React Native without its bridge, in a class of their own.
.class public Lcom/forja/rn/Events;
.super Ljava/lang/Object;

.method public static send(Lcom/facebook/react/bridge/ReactApplicationContext;Ljava/lang/String;)V
    .registers 3
    const-string v0, "vaultOpened"
    invoke-virtual {p0, v0, p1}, Lcom/facebook/react/bridge/ReactApplicationContext;->emitDeviceEvent(Ljava/lang/String;Ljava/lang/Object;)V
    return-void
.end method

.method public static run(Lcom/facebook/react/runtime/ReactHostImpl;Ljava/lang/String;)V
    .registers 4
    const-string v0, "Vault"
    const/4 v1, 0x0
    invoke-virtual {p0, v0, p1, v1}, Lcom/facebook/react/runtime/ReactHostImpl;->callFunctionOnModule(Ljava/lang/String;Ljava/lang/String;Lcom/facebook/react/bridge/NativeArray;)Lcom/facebook/react/interfaces/TaskInterface;
    return-void
.end method

.method public static log(Ljava/lang/String;)V
    .registers 2
    const-string v0, "Vault"
    invoke-static {v0, p0}, Landroid/util/Log;->i(Ljava/lang/String;Ljava/lang/String;)I
    return-void
.end method
