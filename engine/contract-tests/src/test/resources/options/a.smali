# What the user's jadx options change (S3-07): a class, a field and a method of one letter, and a
# method jadx decompiles wrong, and knows it.
.class public La/b/a;
.super Ljava/lang/Object;

.field public b:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public c(I)I
    .registers 4
    iget v0, p0, La/b/a;->b:I
    add-int/2addr v0, p1
    iput v0, p0, La/b/a;->b:I
    return v0
.end method

.method public static knot(ILjava/lang/String;)I
    .registers 6
    const/4 v0, 0x0
    const/4 v1, 0x1
    :b0
    add-int/2addr v0, v1
    if-ge v0, p0, :b1
    :b1
    add-int/2addr v0, v1
    if-ge v0, p0, :b1
    :b2
    :try_s
    invoke-virtual {p1}, Ljava/lang/String;->length()I
    move-result v1
    invoke-virtual {p1}, Ljava/lang/String;->hashCode()I
    move-result v1
    :try_e
    .catch Ljava/lang/RuntimeException; {:try_s .. :try_e} :h
    return v0
    :h
    move-exception v2
    invoke-virtual {v2}, Ljava/lang/Throwable;->hashCode()I
    move-result v0
    return v0
.end method
