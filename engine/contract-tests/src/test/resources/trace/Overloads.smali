# Three functions with the same name: the value goes to one of them.
.class public Lcom/forja/trace/Overloads;
.super Ljava/lang/Object;
.source "Overloads.java"

.method public static start(Ljava/lang/String;J)V
    .registers 5
    invoke-static {p1, p2, p0}, Lcom/forja/trace/Overloads;->put(JLjava/lang/String;)V
    invoke-static {p1, p2}, Lcom/forja/trace/Overloads;->put(J)V
    const-string v0, "x"
    invoke-static {v0}, Lcom/forja/trace/Overloads;->put(Ljava/lang/String;)V
    return-void
.end method

.method public static put(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static put(J)V
    .registers 2
    return-void
.end method

.method public static put(JLjava/lang/String;)V
    .registers 3
    return-void
.end method
