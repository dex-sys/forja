# Reads a string through its field of R.
.class public Lcom/forja/strings/Screen;
.super Ljava/lang/Object;

.method public static greeting()I
    .registers 1
    sget v0, Lcom/forja/strings/R$string;->a:I
    return v0
.end method
