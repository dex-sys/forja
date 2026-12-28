.class public Lcom/forja/access/Clerk;
.super Ljava/lang/Object;

.method public static ask()I
    .registers 1
    invoke-static {}, Lcom/forja/access/Shop;->price()I
    move-result v0
    return v0
.end method
