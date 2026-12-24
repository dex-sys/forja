.class public Lcom/forja/rn/Outer;
.super Ljava/lang/Object;
.annotation system Ldalvik/annotation/MemberClasses;
    value = { Lcom/forja/rn/Outer$Inner;, Lcom/forja/rn/Outer$Other; }
.end annotation

.field private secret:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public reveal()I
    .registers 2
    new-instance v0, Lcom/forja/rn/Outer$Inner;
    invoke-direct {v0, p0}, Lcom/forja/rn/Outer$Inner;-><init>(Lcom/forja/rn/Outer;)V
    invoke-virtual {v0}, Lcom/forja/rn/Outer$Inner;->read()I
    move-result v0
    return v0
.end method

.method static synthetic access$000(Lcom/forja/rn/Outer;)I
    .registers 1
    iget p0, p0, Lcom/forja/rn/Outer;->secret:I
    return p0
.end method
