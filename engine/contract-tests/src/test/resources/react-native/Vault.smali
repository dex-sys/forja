# The module of the app: it calls JavaScript only through Events.
.class public Lcom/forja/rn/Vault;
.super Lcom/forja/rn/BaseVault;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/forja/rn/BaseVault;-><init>()V
    return-void
.end method

.method public openSafe(Ljava/lang/String;)V
    .registers 3
    const/4 v0, 0x0
    invoke-static {v0, p1}, Lcom/forja/rn/Events;->send(Lcom/facebook/react/bridge/ReactApplicationContext;Ljava/lang/String;)V
    invoke-static {v0, p1}, Lcom/forja/rn/Events;->run(Lcom/facebook/react/runtime/ReactHostImpl;Ljava/lang/String;)V
    invoke-static {p1}, Lcom/forja/rn/Events;->log(Ljava/lang/String;)V
    return-void
.end method
