.class public Lcom/forja/accessor/Clerk;
.super Ljava/lang/Object;

.method public static work(Lcom/forja/accessor/Shop;Lcom/forja/accessor/Till;)V
    .registers 5
    invoke-virtual {p0}, Lcom/forja/accessor/Shop;->open()V
    const/4 v0, 0x0
    const/4 v1, 0x1
    const/4 v2, 0x0
    invoke-static {p1, v0, v1, v2}, Lcom/forja/accessor/Till;->pay$default(Lcom/forja/accessor/Till;IILjava/lang/Object;)V
    return-void
.end method
