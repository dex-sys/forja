# A value kept in fields: `only` is written once; `shared`, twice.
.class public Lcom/forja/trace/Fields;
.super Ljava/lang/Object;
.source "Fields.java"

.field private only:Ljava/lang/String;
.field private shared:Ljava/lang/String;
.field private untouched:Ljava/lang/String;

.method public constructor <init>(Ljava/lang/String;Ljava/lang/String;)V
    .registers 3
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    iput-object p1, p0, Lcom/forja/trace/Fields;->only:Ljava/lang/String;
    iput-object p1, p0, Lcom/forja/trace/Fields;->shared:Ljava/lang/String;
    iput-object p2, p0, Lcom/forja/trace/Fields;->untouched:Ljava/lang/String;
    return-void
.end method

.method public reset()V
    .registers 2
    const-string v0, ""
    iput-object v0, p0, Lcom/forja/trace/Fields;->shared:Ljava/lang/String;
    return-void
.end method

.method public readOnly()V
    .registers 2
    iget-object v0, p0, Lcom/forja/trace/Fields;->only:Ljava/lang/String;
    invoke-static {v0}, Lcom/forja/trace/Fields;->sink(Ljava/lang/String;)V
    return-void
.end method

.method public readShared()Ljava/lang/String;
    .registers 2
    iget-object v0, p0, Lcom/forja/trace/Fields;->shared:Ljava/lang/String;
    return-object v0
.end method

.method public readUntouched()V
    .registers 2
    iget-object v0, p0, Lcom/forja/trace/Fields;->untouched:Ljava/lang/String;
    invoke-static {v0}, Lcom/forja/trace/Fields;->sink(Ljava/lang/String;)V
    return-void
.end method

.method public static make(Ljava/lang/String;)Lcom/forja/trace/Fields;
    .registers 3
    new-instance v0, Lcom/forja/trace/Fields;
    const-string v1, "u"
    invoke-direct {v0, p0, v1}, Lcom/forja/trace/Fields;-><init>(Ljava/lang/String;Ljava/lang/String;)V
    return-object v0
.end method

.method public static sink(Ljava/lang/String;)V
    .registers 1
    return-void
.end method
