.class public Lcom/forja/fixtures/Outer$Inner;
.super Ljava/lang/Object;
.source "Outer.java"

.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/fixtures/Outer;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x9
    name = "Inner"
.end annotation

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public twice(I)I
    .registers 3
    mul-int/lit8 v0, p1, 0x2
    return v0
.end method
