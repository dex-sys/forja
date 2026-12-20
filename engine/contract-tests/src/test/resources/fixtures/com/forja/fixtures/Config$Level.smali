.class public final enum Lcom/forja/fixtures/Config$Level;
.super Ljava/lang/Enum;
.source "Config.java"

.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/fixtures/Config;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x4019
    name = "Level"
.end annotation

.annotation system Ldalvik/annotation/Signature;
    value = {
        "Ljava/lang/Enum<",
        "Lcom/forja/fixtures/Config$Level;",
        ">;"
    }
.end annotation

.field private static final synthetic $VALUES:[Lcom/forja/fixtures/Config$Level;

.field public static final enum HIGH:Lcom/forja/fixtures/Config$Level;

.field public static final enum LOW:Lcom/forja/fixtures/Config$Level;

.field private final weight:I

.method static constructor <clinit>()V
    .registers 4
    new-instance v0, Lcom/forja/fixtures/Config$Level;
    const-string v1, "LOW"
    const/4 v2, 0x0
    const/4 v3, 0x1
    invoke-direct {v0, v1, v2, v3}, Lcom/forja/fixtures/Config$Level;-><init>(Ljava/lang/String;II)V
    sput-object v0, Lcom/forja/fixtures/Config$Level;->LOW:Lcom/forja/fixtures/Config$Level;

    new-instance v0, Lcom/forja/fixtures/Config$Level;
    const-string v1, "HIGH"
    const/4 v2, 0x1
    const/16 v3, 0x9
    invoke-direct {v0, v1, v2, v3}, Lcom/forja/fixtures/Config$Level;-><init>(Ljava/lang/String;II)V
    sput-object v0, Lcom/forja/fixtures/Config$Level;->HIGH:Lcom/forja/fixtures/Config$Level;

    invoke-static {}, Lcom/forja/fixtures/Config$Level;->$values()[Lcom/forja/fixtures/Config$Level;
    move-result-object v0
    sput-object v0, Lcom/forja/fixtures/Config$Level;->$VALUES:[Lcom/forja/fixtures/Config$Level;
    return-void
.end method

# As javac 15+ writes it: jadx renames $values when it decompiles the class (S2-20).
.method private static synthetic $values()[Lcom/forja/fixtures/Config$Level;
    .registers 4
    const/4 v0, 0x2
    new-array v0, v0, [Lcom/forja/fixtures/Config$Level;
    sget-object v1, Lcom/forja/fixtures/Config$Level;->LOW:Lcom/forja/fixtures/Config$Level;
    const/4 v2, 0x0
    aput-object v1, v0, v2
    sget-object v1, Lcom/forja/fixtures/Config$Level;->HIGH:Lcom/forja/fixtures/Config$Level;
    const/4 v2, 0x1
    aput-object v1, v0, v2
    return-object v0
.end method

.method private constructor <init>(Ljava/lang/String;II)V
    .registers 4
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(I)V"
        }
    .end annotation
    invoke-direct {p0, p1, p2}, Ljava/lang/Enum;-><init>(Ljava/lang/String;I)V
    iput p3, p0, Lcom/forja/fixtures/Config$Level;->weight:I
    return-void
.end method

.method public static valueOf(Ljava/lang/String;)Lcom/forja/fixtures/Config$Level;
    .registers 2
    const-class v0, Lcom/forja/fixtures/Config$Level;
    invoke-static {v0, p0}, Ljava/lang/Enum;->valueOf(Ljava/lang/Class;Ljava/lang/String;)Ljava/lang/Enum;
    move-result-object v0
    check-cast v0, Lcom/forja/fixtures/Config$Level;
    return-object v0
.end method

.method public static values()[Lcom/forja/fixtures/Config$Level;
    .registers 1
    sget-object v0, Lcom/forja/fixtures/Config$Level;->$VALUES:[Lcom/forja/fixtures/Config$Level;
    invoke-virtual {v0}, [Lcom/forja/fixtures/Config$Level;->clone()Ljava/lang/Object;
    move-result-object v0
    check-cast v0, [Lcom/forja/fixtures/Config$Level;
    return-object v0
.end method

.method public weight()I
    .registers 2
    iget v0, p0, Lcom/forja/fixtures/Config$Level;->weight:I
    return v0
.end method
