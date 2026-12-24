.class public Lcom/forja/rn/Caller;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static count()I
    .registers 3
    invoke-static {}, Lcom/forja/rn/Holder;->all()Ljava/util/List;
    move-result-object v0
    invoke-interface {v0}, Ljava/util/List;->size()I
    move-result v1
    invoke-interface {v0}, Ljava/util/List;->size()I
    move-result v2
    add-int v1, v1, v2
    return v1
.end method
