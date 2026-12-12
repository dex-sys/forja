// Tipos y utilidades del protocolo app ↔ motor. Espejo de engine/protocol (ProtocolVersion).

export interface ProtocolVersion {
  readonly major: number;
  readonly minor: number;
}

/** Versión que habla esta app. Debe coincidir con ProtocolVersion.CURRENT del motor. */
export const PROTOCOL_VERSION: ProtocolVersion = { major: 0, minor: 1 };

const FORMAT = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;

/** Interpreta `MAJOR.MINOR`; lanza `RangeError` si el formato no es válido. */
export function parseProtocolVersion(text: string): ProtocolVersion {
  const m = FORMAT.exec(text);
  if (!m) throw new RangeError(`Versión de protocolo no válida: '${text}'`);
  return { major: Number(m[1]), minor: Number(m[2]) };
}

export function formatProtocolVersion(v: ProtocolVersion): string {
  return `${v.major}.${v.minor}`;
}

/** Dos extremos son compatibles si comparten la versión mayor. */
export function isCompatible(a: ProtocolVersion, b: ProtocolVersion): boolean {
  return a.major === b.major;
}
