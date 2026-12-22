// Numbers and dates as the UI shows them (English, like every other text: RNF-09b).

/** `48.2 MB`, in decimal units like the desktop's file manager. */
export function formatBytes(bytes: number): string {
  const units = ['B', 'kB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  // 999,999 B is "1.0 MB", not "1000 kB".
  while (value >= 999.5 && i < units.length - 1) {
    value /= 1000;
    i++;
  }
  const digits = i === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[i] ?? 'B'}`;
}

/** `12,345` */
/** `Lcom/a/Outer$Inner;` → `com.a.Outer$Inner`: the qualified name of a class id. */
export function qualifiedName(classId: string): string {
  return classId.replace(/^L/, '').replace(/;$/, '').replaceAll('/', '.');
}

/** The package part of a class id: `Lcom/a/B;` → `com.a`; empty for the default package. */
export function packageName(classId: string): string {
  const name = qualifiedName(classId);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(0, dot);
}

/** One for all: making a formatter costs far more than using it, and lists format by the row. */
const COUNT = new Intl.NumberFormat('en');

export function formatCount(n: number): string {
  return COUNT.format(n);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** When a file was last opened: `Today, 18:42`, `Yesterday`, `3 days ago`, `Dec 2`, `Dec 2, 2025`. */
export function formatWhen(then: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(then)) / DAY_MS);
  if (days <= 0) {
    const time = new Intl.DateTimeFormat('en', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(then);
    return `Today, ${time}`;
  }
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${String(days)} days ago`;
  const sameYear = new Date(then).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(then);
}

/** Time spent opening: `4 s`, `1 min 05 s`. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${String(total)} s`;
  const min = Math.floor(total / 60);
  const s = total % 60;
  return `${String(min)} min ${String(s).padStart(2, '0')} s`;
}
