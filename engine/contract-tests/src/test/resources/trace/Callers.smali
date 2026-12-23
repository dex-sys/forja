# Two callers of same(): what one passes does not come back to the other.
.class public Lcom/forja/trace/Callers;
.super Ljava/lang/Object;
.source "Callers.java"

.method public static same(Ljava/lang/String;)Ljava/lang/String;
    .registers 1
    return-object p0
.end method

.method public static make()Ljava/lang/String;
    .registers 1
    const-string v0, "made"
    return-object v0
.end method

.method public static mine()V
    .registers 2
    invoke-static {}, Lcom/forja/trace/Callers;->make()Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Callers;->same(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v1
    invoke-static {v1}, Lcom/forja/trace/Callers;->mineOnly(Ljava/lang/String;)V
    return-void
.end method

.method public static other(Ljava/lang/String;)V
    .registers 2
    invoke-static {p0}, Lcom/forja/trace/Callers;->same(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Callers;->otherOnly(Ljava/lang/String;)V
    return-void
.end method

.method public static mineOnly(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static otherOnly(Ljava/lang/String;)V
    .registers 1
    return-void
.end method
