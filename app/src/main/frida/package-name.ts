/** What names an app in Android: it goes in a command, so nothing else passes for one. */
const PACKAGE = /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/;

export const isPackage = (name: string): boolean => name.length <= 255 && PACKAGE.test(name);
