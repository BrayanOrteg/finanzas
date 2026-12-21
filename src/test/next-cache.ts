import { mock } from "node:test";

/**
 * `revalidatePath` lanza fuera de una request de Next. Llamar ANTES de importar
 * (con `await import()`) la action que se prueba.
 */
export function mockNextCache(): void {
  // Node 26 avisa que `namedExports` pasa a llamarse `exports`, pero Node 24 (el
  // mínimo del proyecto) solo conoce este nombre.
  mock.module("next/cache", {
    namedExports: { revalidatePath: () => {}, revalidateTag: () => {} },
  });
}
