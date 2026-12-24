.class public Lcom/forja/rn/Holder;
.super Ljava/lang/Object;

.field public static some:Ljava/util/List;
    .annotation system Ldalvik/annotation/Signature;
        value = { "Ljava/util/List<", "+Lcom/forja/rn/Item;", ">;" }
    .end annotation
.end field

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static all()Ljava/util/List;
    .registers 1
    .annotation system Ldalvik/annotation/Signature;
        value = { "()", "Ljava/util/List<", "Lcom/forja/rn/Item;", ">;" }
    .end annotation

    const/4 v0, 0x0
    return-object v0
.end method
