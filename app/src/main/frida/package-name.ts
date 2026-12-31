/** What names an app in Android: it goes in a command, so nothing else passes for one. */
const PACKAGE = /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/;

/** A process of an app, as its Manifest or the device calls it: `com.a:sync`, or a name of its own. */
const PROCESS = /^[A-Za-z][\w.]*(?::[\w.-]+)?$/;
export const isProcess = (name: string): boolean => name.length <= 255 && PROCESS.test(name);

export const isPackage = (name: string): boolean => name.length <= 255 && PACKAGE.test(name);
