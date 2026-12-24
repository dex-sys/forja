.class public Lcom/forja/notes/Notes$Inner;
.super Ljava/lang/Object;

.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/notes/Notes;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x1
    name = "Inner"
.end annotation

.field private total:J

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public total()J
    .registers 3
    iget-wide v0, p0, Lcom/forja/notes/Notes$Inner;->total:J
    return-wide v0
.end method
