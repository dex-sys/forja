.class public Lcom/forja/fixtures/Dog;
.super Lcom/forja/fixtures/Animal;
.source "Dog.java"

.method public constructor <init>(Ljava/lang/String;)V
    .registers 2
    invoke-direct {p0, p1}, Lcom/forja/fixtures/Animal;-><init>(Ljava/lang/String;)V
    return-void
.end method

.method public sound()Ljava/lang/String;
    .registers 2
    const-string v0, "woof"
    return-object v0
.end method

.method public greet()Ljava/lang/String;
    .registers 3
    invoke-virtual {p0}, Lcom/forja/fixtures/Dog;->describe()Ljava/lang/String;
    move-result-object v0
    iget-object v1, p0, Lcom/forja/fixtures/Dog;->name:Ljava/lang/String;
    const-string v1, "Lcom/forja/fixtures/Animal;->sound()Ljava/lang/String;"
    return-object v0
.end method
