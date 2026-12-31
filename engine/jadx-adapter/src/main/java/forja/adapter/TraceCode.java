package forja.adapter;

import forja.adapter.MethodCode.Call;
import forja.adapter.MethodCode.Insn;
import forja.adapter.MethodCode.Op;
import forja.adapter.MethodCode.Ref;
import jadx.core.clsp.ClspClass;
import jadx.core.codegen.TypeGen;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.jetbrains.annotations.Nullable;

/**
 * How the functions of a project call each other and share their fields, as a trace asks for it:
 * which functions a call may run, who calls a function, and who writes and reads a field. Read from
 * the bytecode on demand; {@link UseLists} says which methods to look in.
 *
 * <p>Not thread-safe, but for {@link Hierarchy}, which the traces of a project share.
 */
final class TraceCode {

    /** The classes under each class or interface, the ones outside the APK too. */
    static final class Hierarchy {
        /** Sets: most classes are under Object, and a list of those is slow to look in. */
        private final Map<String, Set<ClassNode>> children = new HashMap<>();

        private final Map<String, ClassNode> classes = new HashMap<>();
        private final List<ClassNode> all;
        private final RootNode root;

        /** Of every class, the anonymous ones too: the tree leaves out those jadx inlines. */
        Hierarchy(RootNode root) {
            this.root = root;
            all = List.copyOf(root.getClasses());
            for (ClassNode c : all) classes.put(Ids.of(c), c);
            for (ClassNode c : all) add(c);
        }

        private void add(ClassNode cls) {
            for (String parent : parents(cls)) {
                children.computeIfAbsent(parent, k -> new LinkedHashSet<>(2)).add(cls);
                // jadx knows Android's classes: a List is a Collection too.
                if (classes.get(parent) != null) continue;
                String name = parent.substring(1, parent.length() - 1).replace('/', '.');
                for (String above : cls.root().getClsp().getSuperTypes(name)) {
                    String type = "L" + above.replace('.', '/') + ";";
                    children.computeIfAbsent(type, k -> new LinkedHashSet<>(2)).add(cls);
                }
            }
        }

        /** Its superclass, first, and its interfaces. */
        static List<String> parents(ClassNode cls) {
            List<String> out = new ArrayList<>();
            if (cls.getSuperClass() != null) out.add(type(cls.getSuperClass()));
            for (ArgType i : cls.getInterfaces()) out.add(type(i));
            return out;
        }

        private static String type(ArgType t) {
            return "L" + t.getObject().replace('.', '/') + ";";
        }

        /** Every class of the project under {@code type}, itself left out. */
        Set<ClassNode> under(String type) {
            Set<ClassNode> out = new LinkedHashSet<>();
            var todo = new ArrayDeque<String>();
            todo.add(type);
            while (!todo.isEmpty()) {
                for (ClassNode c : children.getOrDefault(todo.poll(), Set.of())) {
                    if (out.add(c)) todo.add(Ids.of(c));
                }
            }
            return out;
        }
    }

    /**
     * Who calls functions of classes that are not in the APK, by the function's name and types: a
     * call to {@code Runnable.run()} may run any of the project's. It takes one pass over all the
     * code, made the first time it is needed, a stretch at a time.
     */
    static final class OutsideCalls {
        private final Hierarchy hierarchy;
        private final Map<String, List<MethodNode>> callers = new HashMap<>();
        private final Map<String, List<MethodNode>> uses = new HashMap<>();
        private int read; // the classes read so far

        OutsideCalls(Hierarchy hierarchy) {
            this.hierarchy = hierarchy;
        }

        /**
         * Goes on with the pass until {@code until}, in {@link System#nanoTime}; whether it is
         * done. A cancelled one goes on later from where it was.
         */
        synchronized boolean read(long until, Runnable checkCancelled) {
            while (read < hierarchy.all.size()) {
                checkCancelled.run();
                read(hierarchy.all.get(read++));
                if (System.nanoTime() - until >= 0) break;
            }
            return read == hierarchy.all.size();
        }

        synchronized List<MethodNode> of(String shortId) {
            if (read < hierarchy.all.size()) throw new IllegalStateException("Not read yet");
            return callers.getOrDefault(shortId, List.of());
        }

        /** The methods with a call that may be to a function outside the project, once read. */
        synchronized List<MethodNode> using(String shortId) {
            if (read < hierarchy.all.size()) throw new IllegalStateException("Not read yet");
            return uses.getOrDefault(shortId, List.of());
        }

        private static void add(Map<String, List<MethodNode>> to, String shortId, MethodNode m) {
            List<MethodNode> in = to.computeIfAbsent(shortId, k -> new ArrayList<>(2));
            if (in.isEmpty() || in.getLast() != m) in.add(m);
        }

        private void read(ClassNode cls) {
            for (MethodNode m : cls.getMethods()) {
                for (Insn i : new MethodCode(m).insns) {
                    if (i.op != Op.INVOKE || i.ref == null) continue;
                    // Outside, or inherited from outside: not written in the class it names.
                    ClassNode named = hierarchy.classes.get(i.ref.owner());
                    if (named == null || named.searchMethodByShortId(i.ref.shortId()) == null) {
                        add(uses, i.ref.shortId(), m);
                    }
                    if (i.call != Call.VIRTUAL) continue;
                    // Only what a class of the project may answer.
                    if (hierarchy.classes.get(i.ref.owner()) != null) continue;
                    if (!hierarchy.children.containsKey(i.ref.owner())) continue;
                    add(callers, i.ref.shortId(), m);
                }
            }
        }
    }

    /**
     * The methods the compiler adds: {@code compareTo(Object)}, which only calls {@code
     * compareTo(Foo)}. Nobody wrote them and jadx does not print them.
     */
    static final class Bridges {
        private final Function<MethodNode, MethodCode> codes;

        Bridges(Function<MethodNode, MethodCode> codes) {
            this.codes = codes;
        }

        /** The method a bridge calls; any other, itself. */
        MethodNode real(MethodNode m) {
            if (!m.getAccessFlags().isBridge()) return m;
            for (MethodNode o : m.getParentClass().getMethods()) {
                if (o.getAccessFlags().isBridge() || !Usages.isBridgeTo(m, o)) continue;
                String shortId = o.getMethodInfo().getShortId();
                for (Insn i : codes.apply(m).insns) {
                    if (i.op == Op.INVOKE && i.ref != null && i.ref.shortId().equals(shortId)) {
                        return o;
                    }
                }
            }
            return m;
        }
    }

    /**
     * What a call may run.
     *
     * @param methods the functions of the project
     * @param outside the function outside the project it may run too, or null
     * @param among the project's it could run, when they are too many to follow; else none
     */
    record Targets(List<MethodNode> methods, @Nullable Ref outside, Set<MethodNode> among) {
        int many() {
            return among.size();
        }

        /** Whether it runs one function, and that one is known. */
        boolean one() {
            return among.isEmpty() && methods.size() + (outside == null ? 0 : 1) == 1;
        }
    }

    /** Instruction {@code insn} of {@code mth}; {@code one}, whether it can be no other. */
    record Site(MethodNode mth, int insn, boolean one) {}

    /**
     * Sites found.
     *
     * @param partial whether there were more than could be read
     * @param many of the calls left out for having too many {@link Targets}, one of them the
     *     function asked for: how many the one with most has. 0 if there are none.
     */
    record Sites(List<Site> sites, boolean partial, int many) {}

    /** Those of a field, kept apart: to tell them takes the code, which may have been let go. */
    private record Uses(Sites writes, Sites reads) {}

    private static final String OBJECT = "Ljava/lang/Object;";

    /** More functions than these behind one call are not followed. */
    static final int MAX_TARGETS = 12;

    /** Functions read to find who calls another or uses a field. */
    static final int MAX_READ = 2_000;

    private static final int KEPT = 4_000;

    private final Hierarchy hierarchy;
    private final OutsideCalls outsideCalls;
    private final UseLists used;
    private final Bridges bridges = new Bridges(this::of);
    private final Map<MethodNode, MethodCode> codes =
            new LinkedHashMap<>(256, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<MethodNode, MethodCode> eldest) {
                    return size() > KEPT;
                }
            };
    private final Map<String, Targets> answers = new HashMap<>();
    private final Map<String, Set<ClassNode>> under = new HashMap<>();
    private final Map<MethodNode, Sites> callers = new HashMap<>();
    private final Map<FieldNode, Uses> uses = new HashMap<>();

    /** The method {@link #callersReady} was last asked for, and where it may be called. */
    private @Nullable MethodNode lookedFor;

    private Set<MethodNode> toRead = Set.of();

    TraceCode(Hierarchy hierarchy, OutsideCalls outsideCalls, UseLists used) {
        this.hierarchy = hierarchy;
        this.outsideCalls = outsideCalls;
        this.used = used;
    }

    RootNode root() {
        return hierarchy.root;
    }

    MethodCode of(MethodNode mth) {
        return codes.computeIfAbsent(mth, MethodCode::new);
    }

    @Nullable
    ClassNode classOf(String type) {
        return hierarchy.classes.get(type);
    }

    /** Every class of the project under {@code type}, which may be outside it. */
    Set<ClassNode> under(String type) {
        return under.computeIfAbsent(type, hierarchy::under);
    }

    // --- Calls -----------------------------------------------------------------------------------

    Targets targets(MethodCode code, int at) {
        Insn insn = code.insns.get(at);
        Ref ref = insn.ref;
        if (ref == null) return new Targets(List.of(), null, Set.of());
        String owner = ref.owner();
        ClassNode named = classOf(owner);
        if (insn.call == Call.DIRECT) {
            MethodNode m = named == null ? null : method(named, ref.shortId(), new HashSet<>());
            return m == null ? outside(ref, named) : one(m);
        }
        // An object made here is of the class it was made with, not of one under it.
        ClassNode exact = made(code, at);
        if (exact != null) {
            MethodNode m = method(exact, ref.shortId(), new HashSet<>());
            return m == null ? outside(ref, exact) : one(m);
        }
        return answers.computeIfAbsent(ref.id(), k -> answering(ref, named));
    }

    /** What a call to {@code ref}, a function outside the project, may run. */
    Targets answering(Ref ref) {
        return answers.computeIfAbsent(ref.id(), k -> answering(ref, classOf(ref.owner())));
    }

    /** Goes on with the pass over all the code until {@code until}; whether it is done. */
    boolean outsideRead(long until, Runnable checkCancelled) {
        return outsideCalls.read(until, checkCancelled);
    }

    /** See {@link OutsideCalls#using}. */
    List<MethodNode> usesOutside(String shortId) {
        return outsideCalls.using(shortId);
    }

    /** The classes and interfaces of the project over {@code cls} and over those under it. */
    Set<ClassNode> above(ClassNode cls) {
        var todo = new ArrayDeque<ClassNode>();
        todo.add(cls);
        todo.addAll(hierarchy.under(Ids.of(cls)));
        Set<ClassNode> out = new LinkedHashSet<>();
        while (!todo.isEmpty()) {
            for (String type : Hierarchy.parents(todo.poll())) {
                ClassNode parent = classOf(type);
                if (parent != null && out.add(parent)) todo.add(parent);
            }
        }
        return out;
    }

    /** What a call that names {@code mth} may run, on any object. */
    Targets answering(MethodNode mth) {
        var info = mth.getMethodInfo();
        String shortId = info.getShortId();
        var ref =
                new Ref(
                        Ids.of(info.getDeclClass()),
                        info.getName(),
                        MethodCode.params(shortId),
                        shortId.substring(shortId.lastIndexOf(')') + 1));
        return answers.computeIfAbsent(ref.id(), k -> answering(ref, mth.getParentClass()));
    }

    /** What a call to {@code ref} may run, on any object: it is the same wherever it is. */
    private Targets answering(Ref ref, @Nullable ClassNode named) {
        MethodNode declared = named == null ? null : method(named, ref.shortId(), new HashSet<>());
        if (declared != null && !Usages.canOverride(declared)) return one(declared);
        Set<MethodNode> found = new LinkedHashSet<>();
        if (declared != null && !declared.getAccessFlags().isAbstract()) found.add(declared);
        for (ClassNode c : hierarchy.under(ref.owner())) {
            if (c.getAccessFlags().isInterface() || c.getAccessFlags().isAbstract()) {
                // Its own classes come too; a default method is found through them.
                continue;
            }
            MethodNode m = method(c, ref.shortId(), new HashSet<>());
            if (m != null && !m.getAccessFlags().isAbstract()) found.add(m);
        }
        Set<MethodNode> real = new LinkedHashSet<>();
        for (MethodNode m : found) real.add(real(m));
        Ref out = declared == null ? outside(ref, named).outside() : null;
        if (real.isEmpty() && declared != null)
            return new Targets(List.of(declared), null, Set.of());
        if (real.size() > MAX_TARGETS) return new Targets(List.of(), out, real);
        return new Targets(List.copyOf(real), out, Set.of());
    }

    private Targets one(MethodNode m) {
        return new Targets(List.of(real(m)), null, Set.of());
    }

    /**
     * A function outside the project, named by the class that is: {@code this.getString(…)} in an
     * activity is Activity's, and {@code run()} on an interface of the project that extends
     * Runnable, Runnable's.
     */
    private Targets outside(Ref ref, @Nullable ClassNode from) {
        String owner = from == null ? ref.owner() : outsideOwner(from, ref);
        return new Targets(List.of(), new Ref(owner, ref.name(), ref.args(), ref.type()), Set.of());
    }

    private String outsideOwner(ClassNode from, Ref ref) {
        String shortId = ref.shortId();
        Set<ClassNode> passed = new LinkedHashSet<>();
        String parent = null;
        for (ClassNode c = from; c != null && passed.add(c); c = classOf(parent)) {
            if (c.getSuperClass() == null) break;
            parent = Hierarchy.type(c.getSuperClass());
        }
        if (parent != null && classOf(parent) == null && hasMethod(parent, shortId)) return parent;
        // Not of the parent class, as far as is known: of an interface, its own or an inherited.
        String unknown = null;
        var todo = new ArrayDeque<>(passed);
        while (!todo.isEmpty()) {
            for (ArgType i : todo.poll().getInterfaces()) {
                String type = Hierarchy.type(i);
                ClassNode own = classOf(type);
                if (own != null) {
                    if (passed.add(own)) todo.add(own);
                } else if (hasMethod(type, shortId)) {
                    return type;
                } else if (unknown == null && known(type) == null) {
                    unknown = type;
                }
            }
        }
        // Nobody known has it: of what is not known, if anything. Object is, and has it not.
        if (parent != null && classOf(parent) == null && !parent.equals(OBJECT)) return parent;
        return unknown != null ? unknown : ref.owner();
    }

    /** Whether {@code type}, outside the project, is known to have a function, or to inherit it. */
    private boolean hasMethod(String type, String shortId) {
        ClspClass known = known(type);
        if (known == null) return false;
        if (known.getMethodsMap().containsKey(shortId)) return true;
        for (String above : hierarchy.root.getClsp().getSuperTypes(name(type))) {
            ClspClass k = known("L" + above.replace('.', '/') + ";");
            if (k != null && k.getMethodsMap().containsKey(shortId)) return true;
        }
        return false;
    }

    /** The class of the object {@code at} is called on, if it is made in this same function. */
    private @Nullable ClassNode made(MethodCode code, int at) {
        String type = null;
        for (int d : roots(code, at, 0)) {
            if (MethodCode.isParam(d) || code.insns.get(d).op != Op.NEW) return null;
            String t = code.insns.get(d).type;
            if (type != null && !type.equals(t)) return null;
            type = t;
        }
        return type == null ? null : classOf(type);
    }

    /** The definitions behind an argument, followed through the moves and casts. */
    static Set<Integer> roots(MethodCode code, int insn, int arg) {
        Set<Integer> out = new LinkedHashSet<>();
        Set<Integer> seen = new HashSet<>();
        var todo = new ArrayDeque<Integer>();
        for (int d : code.definitions(insn, arg)) todo.add(d);
        while (!todo.isEmpty()) {
            int d = todo.poll();
            if (!seen.add(d)) continue;
            if (!MethodCode.isParam(d) && code.insns.get(d).op == Op.MOVE) {
                for (int s : code.definitions(d, 0)) todo.add(s);
            } else {
                out.add(d);
            }
        }
        return out;
    }

    // --- Callbacks -------------------------------------------------------------------------------

    /** A function of the project that a library may call, with the value as {@code param}. */
    record Callback(MethodNode mth, int param) {}

    /**
     * Those found, how many objects could be behind the argument if they were too many, and whether
     * it may be a lambda linked at run time, whose function is not known.
     */
    record Callbacks(List<Callback> found, int many, boolean dynamic) {
        static final Callbacks NONE = new Callbacks(List.of(), 0, false);
    }

    /** Classes meant to be called back that are not interfaces. */
    private static final Pattern CALLED_BACK =
            Pattern.compile(".*(Listener|Callbacks?|Receiver|Observer|Runnable);");

    /**
     * What a library may run of the object it is given as argument {@code arg} of {@code at}, a
     * listener or a lambda, and be handed the value: a parameter of the type the value goes in
     * with, {@code given}, or an Object. With {@code given} null the value is that object itself.
     */
    Callbacks callbacks(MethodCode code, int at, int arg, @Nullable String given) {
        if (LibraryModel.forgets(code.insns.get(at).ref)) return Callbacks.NONE;
        String face = argument(code.insns.get(at), arg);
        Set<String> called = calledBack(face);
        if (given != null) called.removeIf(id -> !takes(id, given));
        if (called.isEmpty()) return Callbacks.NONE;
        boolean dynamic = false;
        for (int d : roots(code, at, arg)) {
            if (MethodCode.isParam(d)) continue;
            Insn insn = code.insns.get(d);
            dynamic |= insn.op == Op.INVOKE && insn.ref == null;
        }
        Set<ClassNode> objects = objects(code, at, arg, face);
        if (objects.size() > MAX_TARGETS) return new Callbacks(List.of(), objects.size(), dynamic);
        Set<Callback> out = new LinkedHashSet<>();
        for (ClassNode c : objects) {
            for (String shortId : called) {
                MethodNode m = method(c, shortId, new HashSet<>());
                if (m == null || m.getAccessFlags().isAbstract()) continue;
                if (given == null) {
                    out.add(new Callback(real(m), 0));
                    continue;
                }
                List<ArgType> params = m.getMethodInfo().getArgumentsTypes();
                for (int p = 0; p < params.size(); p++) {
                    if (fits(TypeGen.signature(params.get(p)), given)) {
                        out.add(new Callback(real(m), p + 1));
                    }
                }
            }
        }
        return new Callbacks(List.copyOf(out), 0, dynamic);
    }

    /** The type argument {@code arg} of a call goes in with. */
    static String argument(Insn call, int arg) {
        if (call.isStatic) return call.ref.args().get(arg);
        return arg == 0 ? call.ref.owner() : call.ref.args().get(arg - 1);
    }

    /**
     * The functions of {@code type} its object is there to answer, its own and those of the
     * interfaces it extends; none if it is not for that.
     */
    private Set<String> calledBack(String type) {
        Set<String> out = new TreeSet<>(); // what it finds is always in the same order
        if (!type.startsWith("L") || LibraryModel.holds(type)) return out;
        if (!isInterface(type) && !CALLED_BACK.matcher(type).matches()) return out;
        if (under(type, "Ljava/lang/CharSequence;")) return out; // a text, as Spannable
        answers(type, out);
        for (String above : hierarchy.root.getClsp().getSuperTypes(name(type))) {
            String t = "L" + above.replace('.', '/') + ";";
            if (isInterface(t)) answers(t, out);
        }
        out.removeIf(id -> id.startsWith("<"));
        return out;
    }

    private boolean isInterface(String type) {
        ClassNode own = classOf(type);
        if (own != null) return own.getAccessFlags().isInterface();
        ClspClass known = known(type);
        return known != null && known.isInterface();
    }

    /** Adds the functions that {@code type} itself declares and another class may answer. */
    private void answers(String type, Set<String> out) {
        ClassNode own = classOf(type);
        if (own == null) {
            ClspClass known = known(type);
            if (known != null) out.addAll(known.getMethodsMap().keySet());
            return;
        }
        for (MethodNode m : own.getMethods()) {
            if (m.getAccessFlags().isAbstract() || Usages.canOverride(m)) {
                out.add(m.getMethodInfo().getShortId());
            }
        }
    }

    /** Whether a function may be handed what is of type {@code given}, from its short id. */
    private boolean takes(String shortId, String given) {
        for (String p : MethodCode.params(shortId)) if (fits(p, given)) return true;
        return false;
    }

    /** The classes of the project the object given as argument {@code arg} may be of. */
    private Set<ClassNode> objects(MethodCode code, int at, int arg, String face) {
        Set<ClassNode> out = new LinkedHashSet<>();
        for (int d : roots(code, at, arg)) {
            Insn insn = MethodCode.isParam(d) ? null : code.insns.get(d);
            if (insn != null && insn.op == Op.CONST) continue; // null
            // A lambda linked at run time: none of the classes there are.
            if (insn != null && insn.op == Op.INVOKE && insn.ref == null) continue;
            if (insn != null && insn.op == Op.NEW) {
                ClassNode c = classOf(insn.type);
                if (c != null) out.add(c);
                continue;
            }
            String type = face;
            if (insn == null) type = code.paramTypes.get(MethodCode.paramOf(d));
            else if (insn.ref != null) type = insn.ref.type();
            ClassNode c = classOf(type);
            // What is known of it says less than where it goes.
            if (c == null && !under(type, face)) type = face;
            if (c != null && !c.getAccessFlags().isInterface()) {
                if (!c.getAccessFlags().isAbstract()) out.add(c);
            }
            for (ClassNode u : hierarchy.under(type)) {
                var flags = u.getAccessFlags();
                if (!flags.isInterface() && !flags.isAbstract()) out.add(u);
            }
        }
        return out;
    }

    /** Whether a parameter of type {@code param} may be handed what is of type {@code given}. */
    private boolean fits(String param, String given) {
        if (param.equals(given)) return true;
        if (!param.startsWith("L") || given.length() == 1) return false;
        return param.equals("Ljava/lang/Object;") || under(given, param);
    }

    /** Whether {@code type} is a kind of {@code above}. */
    private boolean under(String type, String above) {
        return type.startsWith("L")
                && hierarchy.root.getClsp().getSuperTypes(name(type)).contains(name(above));
    }

    /** {@code Lcom/a/B$C;} as {@code com.a.B$C}. */
    static String name(String type) {
        return type.substring(1, type.length() - 1).replace('/', '.');
    }

    /** What jadx knows of a class outside the project: Android's and Java's. */
    private @Nullable ClspClass known(String type) {
        return hierarchy.root.getClsp().getClsDetails(ArgType.object(name(type)));
    }

    /**
     * Whether {@code mth} answers calls from outside the project: {@code onCreate}, {@code run}.
     */
    boolean answersOutside(MethodNode mth) {
        if (!Usages.canOverride(mth)) return false;
        ClassNode cls = mth.getParentClass();
        Set<String> names = new HashSet<>();
        for (MethodNode m : cls.getMethods()) {
            if (m == mth || (m.getName().equals(mth.getName()) && real(m) == mth)) {
                names.add(m.getMethodInfo().getShortId());
            }
        }
        for (String above : hierarchy.root.getClsp().getSuperTypes(name(Ids.of(cls)))) {
            String type = "L" + above.replace('.', '/') + ";";
            ClspClass known = classOf(type) == null ? known(type) : null;
            if (known == null) continue;
            for (String n : names) if (known.getMethodsMap().containsKey(n)) return true;
        }
        return false;
    }

    /** See {@link Bridges}. */
    MethodNode real(MethodNode m) {
        return bridges.real(m);
    }

    /**
     * Whether {@link #callers} can answer for {@code mth}: it may need {@link OutsideCalls}, which
     * this reads until {@code until}.
     */
    boolean ready(MethodNode mth, long until, Runnable checkCancelled) {
        return callers.containsKey(mth)
                || names(mth).stream().noneMatch(Usages::canOverride)
                || outsideCalls.read(until, checkCancelled);
    }

    /**
     * Whether {@link #callers} can answer for {@code mth} at once: it reads the methods to look in
     * until {@code until}, and the next time it goes on from there.
     */
    boolean callersReady(MethodNode mth, long until, Runnable checkCancelled) {
        Sites known = callers.get(mth);
        if (known != null) {
            // Their code is looked at again, and may have been let go.
            var in = known.sites().stream().map(Site::mth).distinct().toList();
            return readAhead(in, until, checkCancelled);
        }
        if (!ready(mth, until, checkCancelled)) return false;
        // Kept from one answer to the next: a method many override takes a while to look up.
        if (lookedFor != mth) {
            toRead = mayCall(mth);
            lookedFor = mth;
        }
        if (!readAhead(toRead, until, checkCancelled)) return false;
        callers(mth); // kept: what was read may be let go
        toRead = Set.of();
        lookedFor = null;
        return true;
    }

    /** The same for {@link #writes} and {@link #reads}. */
    boolean usesReady(FieldNode fld, long until, Runnable checkCancelled) {
        Uses known = uses.get(fld);
        if (known != null) {
            // As in callersReady.
            var in =
                    Stream.concat(known.writes.sites().stream(), known.reads.sites().stream())
                            .map(Site::mth)
                            .distinct()
                            .toList();
            return readAhead(in, until, checkCancelled);
        }
        if (!readAhead(used.of(fld), until, checkCancelled)) return false;
        uses(fld);
        return true;
    }

    /** Reads those that {@link #find} will look in, one at least; whether they all are. */
    private boolean readAhead(Collection<MethodNode> in, long until, Runnable checkCancelled) {
        boolean late = false;
        int read = 0;
        for (MethodNode m : in) {
            if (read++ == MAX_READ) break;
            if (codes.get(m) != null) continue; // and it is the last to be let go now
            if (late) return false;
            checkCancelled.run();
            of(m);
            late = System.nanoTime() - until >= 0;
        }
        return true;
    }

    /** Where {@code mth} may be called, once {@link #ready}. */
    Sites callers(MethodNode mth) {
        return callers.computeIfAbsent(mth, this::findCallers);
    }

    /** {@code mth} and its bridges: it answers to all their names. */
    Set<MethodNode> names(MethodNode mth) {
        Set<MethodNode> out = new LinkedHashSet<>();
        for (MethodNode m : mth.getParentClass().getMethods()) {
            if (m == mth || (m.getName().equals(mth.getName()) && real(m) == mth)) out.add(m);
        }
        return out;
    }

    /**
     * The methods that may have a call that runs {@code mth}, or one that names it, once {@link
     * #ready}.
     */
    Set<MethodNode> mayCall(MethodNode mth) {
        Set<MethodNode> in = new LinkedHashSet<>();
        for (MethodNode m : names(mth)) {
            // And to the names of what it overrides.
            Set<MethodNode> all = Usages.overridden(m);
            all.add(m);
            for (MethodNode o : all) {
                in.addAll(used.of(o));
                in.add(o); // jadx does not list the calls of a method to itself
            }
            // A class under this one may answer with it to an interface of its own.
            if (Usages.canOverride(m)) in.addAll(lentTo(m));
            // Through Runnable, List and the like: jadx keeps no list of who uses those.
            if (Usages.canOverride(m)) in.addAll(outsideCalls.of(m.getMethodInfo().getShortId()));
        }
        return in;
    }

    private Sites findCallers(MethodNode mth) {
        Set<MethodNode> in = mayCall(mth);
        String name = mth.getName();
        int[] many = {0};
        Sites found =
                find(
                        in,
                        (code, i) -> {
                            Insn insn = code.insns.get(i);
                            if (insn.op != Op.INVOKE || insn.ref == null) return null;
                            if (!insn.ref.name().equals(name)) return null;
                            if (real(code.mth) == mth && code.mth != mth) return null; // its bridge
                            Targets t = targets(code, i);
                            if (t.among().contains(mth)) many[0] = Math.max(many[0], t.many());
                            return t.methods().contains(mth) ? t.one() : null;
                        });
        return new Sites(found.sites(), found.partial(), many[0]);
    }

    /** The callers of the interface methods {@code mth} answers for a class that inherits it. */
    private Set<MethodNode> lentTo(MethodNode mth) {
        Set<MethodNode> out = new LinkedHashSet<>();
        String shortId = mth.getMethodInfo().getShortId();
        for (ClassNode c : hierarchy.under(Ids.of(mth.getParentClass()))) {
            for (ArgType i : c.getInterfaces()) {
                ClassNode face = classOf(Hierarchy.type(i));
                MethodNode m = face == null ? null : method(face, shortId, new HashSet<>());
                if (m != null) out.addAll(used.of(m));
            }
        }
        return out;
    }

    // --- Fields ----------------------------------------------------------------------------------

    @Nullable
    FieldNode field(Ref ref) {
        ClassNode cls = classOf(ref.owner());
        return cls == null ? null : field(cls, ref.shortId(), new HashSet<>());
    }

    /** Where {@code fld} is written. */
    Sites writes(FieldNode fld) {
        return uses(fld).writes;
    }

    /** Where {@code fld} is read. */
    Sites reads(FieldNode fld) {
        return uses(fld).reads;
    }

    private Uses uses(FieldNode fld) {
        return uses.computeIfAbsent(
                fld,
                f -> {
                    Sites all =
                            find(
                                    new LinkedHashSet<>(used.of(f)),
                                    (code, i) -> {
                                        Insn insn = code.insns.get(i);
                                        if (insn.op != Op.FIELD_GET && insn.op != Op.FIELD_PUT)
                                            return null;
                                        if (!insn.ref.name().equals(f.getName())) return null;
                                        return field(insn.ref) == f ? true : null;
                                    });
                    return new Uses(only(all, Op.FIELD_PUT), only(all, Op.FIELD_GET));
                });
    }

    private Sites only(Sites all, Op op) {
        return new Sites(
                all.sites().stream().filter(s -> of(s.mth).insns.get(s.insn).op == op).toList(),
                all.partial(),
                0);
    }

    private interface Match {
        /** Null if the instruction is not one looked for; else {@link Site#one}. */
        @Nullable
        Boolean at(MethodCode code, int insn);
    }

    private Sites find(Set<MethodNode> in, Match match) {
        List<Site> out = new ArrayList<>();
        int read = 0;
        for (MethodNode m : in) {
            if (read++ == MAX_READ) return new Sites(out, true, 0);
            MethodCode code = of(m);
            for (int i = 0; i < code.insns.size(); i++) {
                Boolean one = match.at(code, i);
                if (one != null) out.add(new Site(m, i, one));
            }
        }
        return new Sites(out, false, 0);
    }

    // --- Names -----------------------------------------------------------------------------------

    /** The method {@code cls} answers a call with: its own, or the first above it. */
    @Nullable
    MethodNode method(ClassNode cls, String shortId, Set<ClassNode> seen) {
        if (!seen.add(cls)) return null;
        MethodNode own = cls.searchMethodByShortId(shortId);
        if (own != null) return own;
        MethodNode inherited = null;
        for (String type : Hierarchy.parents(cls)) {
            ClassNode parent = classOf(type);
            MethodNode m = parent == null ? null : method(parent, shortId, seen);
            if (m == null) continue;
            if (!m.getAccessFlags().isAbstract()) return m;
            if (inherited == null) inherited = m; // unless an interface has it written
        }
        return inherited;
    }

    private @Nullable FieldNode field(ClassNode cls, String shortId, Set<ClassNode> seen) {
        if (!seen.add(cls)) return null;
        FieldNode own = cls.searchFieldByShortId(shortId);
        if (own != null) return own;
        for (String type : Hierarchy.parents(cls)) {
            ClassNode parent = classOf(type);
            FieldNode f = parent == null ? null : field(parent, shortId, seen);
            if (f != null) return f;
        }
        return null;
    }
}
