# A parent class: Round overrides draw(), Flat inherits it.
.class public Lcom/forja/trace/Shape;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public draw(Ljava/lang/String;)Ljava/lang/String;
    .registers 2
    return-object p1
.end method
