.class public Lcom/forja/rn/Sub;
.super Lcom/forja/rn/Base;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/forja/rn/Base;-><init>()V
    return-void
.end method

.method public a()V
    .registers 2
    const/4 v0, 0x2
    sput v0, Lcom/forja/rn/Base;->total:I
    return-void
.end method
