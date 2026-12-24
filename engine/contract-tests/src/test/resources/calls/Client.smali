.class public Lcom/forja/calls/Client;
.super Ljava/lang/Object;

.method public static run(Lcom/forja/calls/Vault;)V
    .registers 2
    const-string v0, "a"
    invoke-virtual {p0, v0}, Lcom/forja/calls/Vault;->open(Ljava/lang/String;)V
    invoke-virtual {p0}, Lcom/forja/calls/Vault;->nativeHash()I
    return-void
.end method
