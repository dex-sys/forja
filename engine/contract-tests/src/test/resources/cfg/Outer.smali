.class public Lcom/forja/cfg/Outer;
.super Ljava/lang/Object;

.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Lcom/forja/cfg/Outer$Inner;
    }
.end annotation

.method public static twice(I)I
    .registers 2
    add-int v0, p0, p0
    return v0
.end method
