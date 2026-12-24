.class public Lcom/forja/calls/Vault$Button;
.super Ljava/lang/Object;

.field final synthetic this$0:Lcom/forja/calls/Vault;

.method public constructor <init>(Lcom/forja/calls/Vault;)V
    .registers 2
    iput-object p1, p0, Lcom/forja/calls/Vault$Button;->this$0:Lcom/forja/calls/Vault;
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public press()V
    .registers 3
    iget-object v0, p0, Lcom/forja/calls/Vault$Button;->this$0:Lcom/forja/calls/Vault;
    const-string v1, "x"
    invoke-virtual {v0, v1}, Lcom/forja/calls/Vault;->open(Ljava/lang/String;)V
    return-void
.end method
