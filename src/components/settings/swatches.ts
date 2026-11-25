/**
 * Colores disponibles para cuentas y categorías.
 *
 * Son los tonos del tema (Resident Evil) que se distinguen sobre el fondo oscuro.
 * Antes había 12 posiciones con 5 colores repetidos, y los diálogos los usaban
 * como `key` de React: dos hijos con la misma clave, y Next reportaba 15 issues
 * en cada apertura del diálogo.
 */
export const SWATCH_COLORS = [
  "#a51e24", // sangre
  "#c1272d", // sangre brillante
  "#6e2a24", // óxido
  "#7a9b43", // hierba
  "#c9a13b", // peligro
  "#3e7d70", // verde azul
  "#4f8f81", // información
  "#8f8a7a", // gris hueso
  "#d8d3c5", // hueso
  "#4a4c3a", // borde fuerte
] as const;
