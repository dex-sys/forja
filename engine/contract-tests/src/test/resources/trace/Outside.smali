# Functions of Java and Android: leaves. What comes out of them is possible.
.class public Lcom/forja/trace/Outside;
.super Ljava/lang/Object;
.source "Outside.java"

.field private list:Ljava/util/List;

.method public static text(Ljava/lang/String;)V
    .registers 3
    invoke-virtual {p0}, Ljava/lang/String;->trim()Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Outside;->sink(Ljava/lang/Object;)V
    # What it says of the value is not the value.
    invoke-virtual {p0}, Ljava/lang/String;->length()I
    move-result v0
    invoke-static {v0}, Lcom/forja/trace/Outside;->number(I)V
    return-void
.end method

.method public static boxed(I)V
    .registers 2
    invoke-static {p0}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Outside;->sink(Ljava/lang/Object;)V
    return-void
.end method

.method public keep(Ljava/lang/String;)V
    .registers 3
    iget-object v0, p0, Lcom/forja/trace/Outside;->list:Ljava/util/List;
    invoke-interface {v0, p1}, Ljava/util/List;->add(Ljava/lang/Object;)Z
    return-void
.end method

.method public show()V
    .registers 3
    iget-object v0, p0, Lcom/forja/trace/Outside;->list:Ljava/util/List;
    const/4 v1, 0x0
    invoke-interface {v0, v1}, Ljava/util/List;->get(I)Ljava/lang/Object;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Outside;->sink(Ljava/lang/Object;)V
    return-void
.end method

.method public static sink(Ljava/lang/Object;)V
    .registers 1
    return-void
.end method

.method public static number(I)V
    .registers 1
    return-void
.end method
