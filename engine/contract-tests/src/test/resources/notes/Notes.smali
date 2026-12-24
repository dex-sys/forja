# What a note can be tied to (S3-05): fields, methods, statements, labels, a lambda written inline.
.class public Lcom/forja/notes/Notes;
.super Ljava/lang/Object;

.implements Ljava/lang/Comparable;

.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Lcom/forja/notes/Notes$Inner;
    }
.end annotation

.field public count:I

.field public static final NAME:Ljava/lang/String; = "notes"

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public run(I)V
    .registers 3
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 10
    const-string v0, "first"
    invoke-static {v0}, Lcom/forja/notes/Notes;->log(Ljava/lang/String;)V
    if-lez p1, :done
    const-string v0, "second"
    invoke-static {v0}, Lcom/forja/notes/Notes;->log(Ljava/lang/String;)V
    :done
    return-void
.end method

.method public static log(Ljava/lang/String;)V
    .registers 2
    sget-object v0, Ljava/lang/System;->out:Ljava/io/PrintStream;
    invoke-virtual {v0, p0}, Ljava/io/PrintStream;->println(Ljava/lang/String;)V
    return-void
.end method

.method public static make()Ljava/lang/Runnable;
    .registers 1
    invoke-custom {}, call_site_0("run", ()Ljava/lang/Runnable;, ()V, invoke-static@Lcom/forja/notes/Notes;->lambda$make$0()V, ()V)@Ljava/lang/invoke/LambdaMetafactory;->metafactory(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodHandle;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;
    move-result-object v0
    return-object v0
.end method

.method private static synthetic lambda$make$0()V
    .registers 1
    const-string v0, "inside"
    invoke-static {v0}, Lcom/forja/notes/Notes;->log(Ljava/lang/String;)V
    return-void
.end method

.method public compareTo(Lcom/forja/notes/Notes;)I
    .registers 3
    iget v0, p0, Lcom/forja/notes/Notes;->count:I
    iget v1, p1, Lcom/forja/notes/Notes;->count:I
    sub-int/2addr v0, v1
    return v0
.end method

.method public bridge synthetic compareTo(Ljava/lang/Object;)I
    .registers 3
    check-cast p1, Lcom/forja/notes/Notes;
    invoke-virtual {p0, p1}, Lcom/forja/notes/Notes;->compareTo(Lcom/forja/notes/Notes;)I
    move-result v0
    return v0
.end method
