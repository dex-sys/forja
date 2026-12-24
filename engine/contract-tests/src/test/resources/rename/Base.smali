.class public Lcom/forja/rn/Base;
.super Ljava/lang/Object;

.field public f:I

.field public static total:I

.field public do:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public a()V
    .registers 2
    const/4 v0, 0x1
    iput v0, p0, Lcom/forja/rn/Base;->f:I
    iput v0, p0, Lcom/forja/rn/Base;->do:I
    return-void
.end method

.method public a(I)V
    .registers 2
    iput p1, p0, Lcom/forja/rn/Base;->f:I
    return-void
.end method

.method public other()V
    .registers 1
    return-void
.end method

.method public א()V
    .registers 1
    return-void
.end method
