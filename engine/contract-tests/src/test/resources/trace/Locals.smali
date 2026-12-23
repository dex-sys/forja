# Variables that jadx declares apart, or that change after they get a value.
.class public Lcom/forja/trace/Locals;
.super Ljava/lang/Object;
.source "Locals.java"

# `int i;` comes before any statement, in the register of the parameter.
.method public static apart(Ljava/lang/String;)V
    .registers 2
    if-nez p0, :text
    const/4 v0, 0x1
    invoke-static {v0}, Lcom/forja/trace/Locals;->other(I)V
    invoke-static {}, Lcom/forja/trace/Locals;->amount()I
    move-result p0
    goto :end
    :text
    const/4 v0, 0x2
    invoke-static {v0}, Lcom/forja/trace/Locals;->other(I)V
    invoke-virtual {p0}, Ljava/lang/String;->hashCode()I
    move-result p0
    :end
    invoke-static {p0}, Lcom/forja/trace/Locals;->sink(I)V
    return-void
.end method

# while (total < 100) { total += amount(); other(total); }
.method public static adds()V
    .registers 2
    const/4 v0, 0x0
    :loop
    const/16 v1, 0x64
    if-ge v0, v1, :end
    invoke-static {}, Lcom/forja/trace/Locals;->amount()I
    move-result v1
    add-int/2addr v0, v1
    invoke-static {v0}, Lcom/forja/trace/Locals;->other(I)V
    goto :loop
    :end
    return-void
.end method

# for (int i = 0; i < 100; i += amount()) other(i);
.method public static steps()V
    .registers 2
    const/4 v0, 0x0
    :loop
    const/16 v1, 0x64
    if-ge v0, v1, :end
    invoke-static {v0}, Lcom/forja/trace/Locals;->other(I)V
    invoke-static {}, Lcom/forja/trace/Locals;->amount()I
    move-result v1
    add-int/2addr v0, v1
    goto :loop
    :end
    return-void
.end method

# The jump lands on a nop.
.method public static nops(Ljava/lang/String;Z)V
    .registers 4
    invoke-virtual {p0}, Ljava/lang/String;->length()I
    move-result v0
    if-eqz p1, :end
    const/4 v0, 0x7
    goto :end
    const/4 v0, 0x5
    :end
    nop
    invoke-static {v0}, Lcom/forja/trace/Locals;->sink(I)V
    return-void
.end method

# if ((i & 1) == 0 || (s = text()) == null) s = name(); the register of s holds i & 1 first.
.method public static within(I)V
    .registers 3
    and-int/lit8 v0, p0, 0x1
    if-eqz v0, :no
    invoke-static {}, Lcom/forja/trace/Locals;->text()Ljava/lang/String;
    move-result-object v0
    if-nez v0, :end
    :no
    invoke-static {}, Lcom/forja/trace/Locals;->name()Ljava/lang/String;
    move-result-object v0
    :end
    invoke-static {v0}, Lcom/forja/trace/Locals;->show(Ljava/lang/String;)V
    return-void
.end method

.method public static text()Ljava/lang/String;
    .registers 1
    const-string v0, "text"
    return-object v0
.end method

.method public static name()Ljava/lang/String;
    .registers 1
    const-string v0, "name"
    return-object v0
.end method

.method public static show(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

# i += j: both go to sink().
.method public static sum(II)V
    .registers 2
    add-int/2addr p0, p1
    invoke-static {p0}, Lcom/forja/trace/Locals;->sink(I)V
    return-void
.end method

.method public static twice(I)V
    .registers 1
    invoke-static {p0, p0}, Lcom/forja/trace/Locals;->pair(II)V
    return-void
.end method

.method public static pair(II)V
    .registers 2
    return-void
.end method

.method public static amount()I
    .registers 1
    const/16 v0, 0x2a
    return v0
.end method

.method public static other(I)V
    .registers 1
    return-void
.end method

.method public static sink(I)V
    .registers 1
    return-void
.end method
