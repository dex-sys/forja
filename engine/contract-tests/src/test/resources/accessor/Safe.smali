# As an inner class of the source made top-level by an obfuscator: its private members are reached
# through functions of the compiler.
.class public Lcom/forja/accessor/Safe;
.super Ljava/lang/Object;

.field private code:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method private open(I)I
    .registers 3
    iget v0, p0, Lcom/forja/accessor/Safe;->code:I
    add-int/2addr v0, p1
    return v0
.end method

.method static synthetic access$000(Lcom/forja/accessor/Safe;)I
    .registers 2
    iget v0, p0, Lcom/forja/accessor/Safe;->code:I
    return v0
.end method

.method static synthetic access$100(Lcom/forja/accessor/Safe;I)I
    .registers 3
    invoke-direct {p0, p1}, Lcom/forja/accessor/Safe;->open(I)I
    move-result v0
    return v0
.end method
