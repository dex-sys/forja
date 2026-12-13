.class public final Lcom/forja/fixtures/Config;
.super Ljava/lang/Object;
.source "Config.java"

.field public static final NAME:Ljava/lang/String; = "forja"

.field private static counter:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static next()I
    .registers 2
    sget v0, Lcom/forja/fixtures/Config;->counter:I
    add-int/lit8 v0, v0, 0x1
    sput v0, Lcom/forja/fixtures/Config;->counter:I
    return v0
.end method
