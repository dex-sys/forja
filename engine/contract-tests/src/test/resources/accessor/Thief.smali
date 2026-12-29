.class public Lcom/forja/accessor/Thief;
.super Ljava/lang/Object;

.method public static look(Lcom/forja/accessor/Safe;)I
    .registers 2
    invoke-static {p0}, Lcom/forja/accessor/Safe;->access$000(Lcom/forja/accessor/Safe;)I
    move-result v0
    return v0
.end method

.method public static force(Lcom/forja/accessor/Safe;)I
    .registers 3
    const/16 v0, 0x9
    invoke-static {p0, v0}, Lcom/forja/accessor/Safe;->access$100(Lcom/forja/accessor/Safe;I)I
    move-result v0
    return v0
.end method
