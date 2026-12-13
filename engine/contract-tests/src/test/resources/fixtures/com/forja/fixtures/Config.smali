.class public final Lcom/forja/fixtures/Config;
.super Ljava/lang/Object;
.source "Config.java"

.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Lcom/forja/fixtures/Config$Level;
    }
.end annotation

.field public static final NAME:Ljava/lang/String; = "forja"

.field private static counter:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static defaultLevel()Lcom/forja/fixtures/Config$Level;
    .registers 1
    sget-object v0, Lcom/forja/fixtures/Config$Level;->LOW:Lcom/forja/fixtures/Config$Level;
    return-object v0
.end method

.method public static next()I
    .registers 2
    sget v0, Lcom/forja/fixtures/Config;->counter:I
    add-int/lit8 v0, v0, 0x1
    sput v0, Lcom/forja/fixtures/Config;->counter:I
    return v0
.end method
