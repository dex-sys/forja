.class public Lcom/forja/rn/PartUser;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static count()I
    .registers 3
    invoke-static {}, Lcom/forja/rn/Parts;->part()Lcom/forja/rn/Crate$Part;
    move-result-object v0
    invoke-virtual {v0}, Lcom/forja/rn/Crate$Part;->size()I
    move-result v1
    invoke-virtual {v0}, Lcom/forja/rn/Crate$Part;->size()I
    move-result v2
    add-int v1, v1, v2
    return v1
.end method
