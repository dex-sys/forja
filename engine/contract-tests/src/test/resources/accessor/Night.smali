# Its super.open() runs the one of Shop, never that of Till.
.class public Lcom/forja/accessor/Night;
.super Lcom/forja/accessor/Shop;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/forja/accessor/Shop;-><init>()V
    return-void
.end method

.method public open()V
    .registers 1
    invoke-super {p0}, Lcom/forja/accessor/Shop;->open()V
    return-void
.end method
