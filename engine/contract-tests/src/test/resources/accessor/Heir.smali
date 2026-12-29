# Its Java does not write super(): only the bytecode says that it calls the constructor.
.class public Lcom/forja/accessor/Heir;
.super Lcom/forja/accessor/Safe;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/forja/accessor/Safe;-><init>()V
    return-void
.end method
