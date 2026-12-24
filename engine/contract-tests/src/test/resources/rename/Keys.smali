.class public Lcom/forja/rn/Keys;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static key()Ljava/lang/String;
    .registers 1
    const-string v0, "forja-config-key"
    return-object v0
.end method
