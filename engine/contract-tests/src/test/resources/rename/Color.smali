.class public final enum Lcom/forja/rn/Color;
.super Ljava/lang/Enum;

.field public static final enum a:Lcom/forja/rn/Color;
.field public static final enum b:Lcom/forja/rn/Color;
.field private static final synthetic c:[Lcom/forja/rn/Color;

.method static constructor <clinit>()V
    .registers 5
    new-instance v0, Lcom/forja/rn/Color;
    const-string v1, "RED"
    const/4 v2, 0x0
    invoke-direct {v0, v1, v2}, Lcom/forja/rn/Color;-><init>(Ljava/lang/String;I)V
    sput-object v0, Lcom/forja/rn/Color;->a:Lcom/forja/rn/Color;
    new-instance v1, Lcom/forja/rn/Color;
    const-string v2, "BLUE"
    const/4 v3, 0x1
    invoke-direct {v1, v2, v3}, Lcom/forja/rn/Color;-><init>(Ljava/lang/String;I)V
    sput-object v1, Lcom/forja/rn/Color;->b:Lcom/forja/rn/Color;
    filled-new-array {v0, v1}, [Lcom/forja/rn/Color;
    move-result-object v0
    sput-object v0, Lcom/forja/rn/Color;->c:[Lcom/forja/rn/Color;
    return-void
.end method

.method private constructor <init>(Ljava/lang/String;I)V
    .registers 3
    invoke-direct {p0, p1, p2}, Ljava/lang/Enum;-><init>(Ljava/lang/String;I)V
    return-void
.end method

.method public static valueOf(Ljava/lang/String;)Lcom/forja/rn/Color;
    .registers 2
    const-class v0, Lcom/forja/rn/Color;
    invoke-static {v0, p0}, Ljava/lang/Enum;->valueOf(Ljava/lang/Class;Ljava/lang/String;)Ljava/lang/Enum;
    move-result-object v0
    check-cast v0, Lcom/forja/rn/Color;
    return-object v0
.end method

.method public static values()[Lcom/forja/rn/Color;
    .registers 1
    sget-object v0, Lcom/forja/rn/Color;->c:[Lcom/forja/rn/Color;
    invoke-virtual {v0}, [Lcom/forja/rn/Color;->clone()Ljava/lang/Object;
    move-result-object v0
    check-cast v0, [Lcom/forja/rn/Color;
    return-object v0
.end method
