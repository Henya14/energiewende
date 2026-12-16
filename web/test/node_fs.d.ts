// The few node:fs calls the balance report uses (no @types/node in this project).
declare module "node:fs" {
  export function writeFileSync(path: string, data: string): void;
}
