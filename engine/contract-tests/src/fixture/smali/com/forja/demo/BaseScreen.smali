# The inherited method and field of the demo app.
.class public Lcom/forja/demo/BaseScreen;
.super Ljava/lang/Object;
.source "BaseScreen.java"

.field protected title:Ljava/lang/String;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public log(Ljava/lang/String;)V
    .registers 2
    iput-object p1, p0, Lcom/forja/demo/BaseScreen;->title:Ljava/lang/String;
    return-void
.end method
