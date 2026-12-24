# A private function and a private field that an inner class reaches through the functions the
# compiler adds (`access$…`). jadx writes them where they are called and forgets who called them.
.class public Lcom/forja/trace/Accessed;
.super Ljava/lang/Object;

.field private data:Ljava/lang/String;

.method public static final synthetic access$build(Lcom/forja/trace/Accessed;)Ljava/lang/String;
    .registers 1
    invoke-direct {p0}, Lcom/forja/trace/Accessed;->build()Ljava/lang/String;
    move-result-object p0
    return-object p0
.end method

.method public static final synthetic access$getData$p(Lcom/forja/trace/Accessed;)Ljava/lang/String;
    .registers 1
    iget-object p0, p0, Lcom/forja/trace/Accessed;->data:Ljava/lang/String;
    return-object p0
.end method

.method private build()Ljava/lang/String;
    .registers 3
    new-instance v0, Ljava/lang/String;
    invoke-direct {v0}, Ljava/lang/String;-><init>()V
    invoke-virtual {v0}, Ljava/lang/String;->length()I
    return-object v0
.end method

.method public keep(Ljava/lang/String;)V
    .registers 2
    iput-object p1, p0, Lcom/forja/trace/Accessed;->data:Ljava/lang/String;
    return-void
.end method

# The same with functions somebody wrote.
.method public plain()Ljava/lang/String;
    .registers 2
    iget-object v0, p0, Lcom/forja/trace/Accessed;->data:Ljava/lang/String;
    return-object v0
.end method

.method public wrapped()Ljava/lang/String;
    .registers 2
    invoke-virtual {p0}, Lcom/forja/trace/Accessed;->plain()Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method
