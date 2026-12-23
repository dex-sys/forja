# Recursion, and two functions that call each other.
.class public Lcom/forja/trace/Cycles;
.super Ljava/lang/Object;
.source "Cycles.java"

.method public static down(Ljava/lang/String;I)Ljava/lang/String;
    .registers 3
    if-nez p1, :more
    return-object p0
    :more
    add-int/lit8 v0, p1, -0x1
    invoke-static {p0, v0}, Lcom/forja/trace/Cycles;->down(Ljava/lang/String;I)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method

.method public static ping(Ljava/lang/String;I)V
    .registers 3
    if-eqz p1, :end
    invoke-static {p1, p0}, Lcom/forja/trace/Cycles;->pong(ILjava/lang/String;)V
    :end
    return-void
.end method

.method public static pong(ILjava/lang/String;)V
    .registers 3
    add-int/lit8 v0, p0, -0x1
    invoke-static {p1, v0}, Lcom/forja/trace/Cycles;->ping(Ljava/lang/String;I)V
    return-void
.end method
