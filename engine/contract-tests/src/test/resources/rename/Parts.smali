.class public Lcom/forja/rn/Parts;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static part()Lcom/forja/rn/Crate$Part;
    .registers 1
    .annotation system Ldalvik/annotation/Signature;
        value = { "()", "Lcom/forja/rn/Crate<", "Lcom/forja/rn/Item;", ">.Part;" }
    .end annotation

    const/4 v0, 0x0
    return-object v0
.end method
