# Conditions for the `holds` of method/cfg (S2-16): the bytecode often jumps when Java's is false.
.class public Lcom/forja/cfg/Conditions;
.super Ljava/lang/Object;

.field public static final SHARED:Ljava/util/concurrent/atomic/AtomicReference;

# Jumps to the else.
.method public static choose(I)V
    .registers 1
    if-ltz p0, :negative
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    goto :end
    :negative
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    :end
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

# The if at the end of the body goes back to the header of the loop.
.method public static drain(Ljava/util/Iterator;)V
    .registers 2
    :top
    invoke-interface {p0}, Ljava/util/Iterator;->hasNext()Z
    move-result v0
    if-eqz v0, :done
    invoke-interface {p0}, Ljava/util/Iterator;->next()Ljava/lang/Object;
    move-result-object v0
    if-eqz v0, :top
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    goto :top
    :done
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

.method public static both(ZZ)V
    .registers 2
    if-eqz p0, :out
    if-eqz p1, :out
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    :out
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

.method public static either(ZZ)V
    .registers 2
    if-nez p0, :in
    if-eqz p1, :out
    :in
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    :out
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

# The body is an increment: does jadx mark it?
.method public static bump(ZI)I
    .registers 2
    if-eqz p0, :skip
    add-int/lit8 p1, p1, 0x1
    :skip
    return p1
.end method

.method public static pick(Z)I
    .registers 2
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    if-eqz p0, :other
    const/4 v0, 0x1
    goto :end
    :other
    const/4 v0, 0x2
    :end
    mul-int/lit8 v0, v0, 0x3
    return v0
.end method

.method public static yes()V
    .registers 0
    return-void
.end method

.method public static no()V
    .registers 0
    return-void
.end method

.method public static after()V
    .registers 0
    return-void
.end method

# jadx writes the shared return inside the outer if, as an early exit: its mark there says nothing
# of where the way that skips the body lands.
.method public static early(ZZZ)V
    .registers 4
    if-eqz p0, :end
    if-eqz p1, :f
    if-eqz p2, :f
    const/4 v0, 0x1
    goto :g
    :f
    const/4 v0, 0x0
    :g
    if-eqz v0, :n1
    invoke-static {v0}, Lcom/forja/cfg/Conditions;->use(Z)V
    goto :end
    :n1
    if-eqz p2, :n2
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    :n2
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    :end
    return-void
.end method

.method public static use(Z)V
    .registers 1
    return-void
.end method

# The usual early return: the other way surely lands after the if.
.method public static guard(Ljava/lang/String;)V
    .registers 1
    if-nez p0, :on
    :end
    return-void
    :on
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    if-eqz p0, :end
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    goto :end
.end method

# jadx writes the code of :two twice, in the inner else and in the outer one: a mark inside the outer
# if does not say that the way that goes to :two is the one into it.
.method public static copied(ZZZ)V
    .registers 4
    if-eqz p0, :two
    if-eqz p1, :f
    if-eqz p2, :f
    const/4 v0, 0x1
    goto :g
    :f
    const/4 v0, 0x0
    :g
    if-eqz v0, :two
    invoke-static {v0}, Lcom/forja/cfg/Conditions;->use(Z)V
    goto :end
    :two
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    :end
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

# jadx writes :d twice, in the inner if and in the outer "else if": one copy inside the inner body
# and one out of it. The other way, :no, has one place only, out of the body.
.method public static either(ZZZ)V
    .registers 3
    if-eqz p0, :alt
    if-eqz p1, :no
    :d
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    goto :end
    :no
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    goto :end
    :alt
    if-nez p2, :d
    :end
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

# The same, with an if in :d: the block shows "if (z3) {" twice, and either could be taken for it.
.method public static twice(ZZZ)V
    .registers 3
    if-eqz p0, :alt
    if-eqz p1, :no
    :d
    invoke-static {}, Lcom/forja/cfg/Conditions;->yes()V
    if-eqz p2, :end
    invoke-static {}, Lcom/forja/cfg/Conditions;->no()V
    goto :end
    :no
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    goto :end
    :alt
    if-nez p2, :d
    :end
    invoke-static {}, Lcom/forja/cfg/Conditions;->after()V
    return-void
.end method

# A do/while with two tests: the block of the second one shows "do {", which is no condition.
.method public static again(Ljava/lang/Object;)V
    .registers 4
    :loop
    sget-object v0, Lcom/forja/cfg/Conditions;->SHARED:Ljava/util/concurrent/atomic/AtomicReference;
    const/4 v1, 0x0
    invoke-virtual {v0, v1, p0}, Ljava/util/concurrent/atomic/AtomicReference;->compareAndSet(Ljava/lang/Object;Ljava/lang/Object;)Z
    move-result v1
    if-nez v1, :out
    invoke-virtual {v0}, Ljava/util/concurrent/atomic/AtomicReference;->get()Ljava/lang/Object;
    move-result-object v1
    if-eqz v1, :loop
    :out
    invoke-virtual {v0}, Ljava/util/concurrent/atomic/AtomicReference;->get()Ljava/lang/Object;
    move-result-object v0
    invoke-virtual {v0}, Ljava/lang/Object;->toString()Ljava/lang/String;
    return-void
.end method
