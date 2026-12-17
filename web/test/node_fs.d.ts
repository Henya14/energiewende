// The few node:fs calls the balance report uses (no @types/node in this project).
declare module "node:fs" {
  export function writeFileSync(path: string, data: string): void;
}

// Share codes made by hand in test/share.test.ts.
declare module "node:zlib" {
  export function deflateRawSync(data: Uint8Array): Uint8Array;
}
