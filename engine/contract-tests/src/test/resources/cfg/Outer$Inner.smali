.class public Lcom/forja/cfg/Outer$Inner;
.super Ljava/lang/Object;

.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/cfg/Outer;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x9
    name = "Inner"
.end annotation

.method public static twice(I)I
    .registers 2
    if-ltz p0, :negative
    mul-int/lit8 v0, p0, 0x2
    return v0
    :negative
    const/4 v0, 0x0
    return v0
.end method
