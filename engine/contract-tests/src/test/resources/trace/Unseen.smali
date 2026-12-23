# Where the bytecode does not say what happens to the value: reflection, native code, arrays.
.class public Lcom/forja/trace/Unseen;
.super Ljava/lang/Object;
.source "Unseen.java"

.method public static reflect(Ljava/lang/reflect/Method;Ljava/lang/String;)V
    .registers 5
    const/4 v0, 0x1
    new-array v0, v0, [Ljava/lang/Object;
    const/4 v1, 0x0
    aput-object p1, v0, v1
    const/4 v2, 0x0
    invoke-virtual {p0, v2, v0}, Ljava/lang/reflect/Method;->invoke(Ljava/lang/Object;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Unseen;->sink(Ljava/lang/Object;)V
    return-void
.end method

.method public static sealed(Ljava/lang/String;)V
    .registers 2
    invoke-static {p0}, Lcom/forja/trace/Unseen;->seal(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Unseen;->sink(Ljava/lang/Object;)V
    return-void
.end method

.method public static native seal(Ljava/lang/String;)Ljava/lang/String;
.end method

# Any of the array may be read: the value, or the other.
.method public static array(Ljava/lang/String;Ljava/lang/String;I)V
    .registers 5
    filled-new-array {p0, p1}, [Ljava/lang/String;
    move-result-object v0
    aget-object v1, v0, p2
    invoke-static {v1}, Lcom/forja/trace/Unseen;->sink(Ljava/lang/Object;)V
    return-void
.end method

.method public static sink(Ljava/lang/Object;)V
    .registers 1
    return-void
.end method
