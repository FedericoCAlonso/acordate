import { Practice } from '../models/Practice.js';

/**
 * Lee un archivo JSON relativo al módulo actual usando fetch en navegador o fs en Node.js.
 * @param {string} relativePath Ruta relativa (ej. './catalog.json').
 * @returns {Promise<Array<object>>} Arreglo JSON parseado.
 */
async function readJsonFile(relativePath) {
  const url = new URL(relativePath, import.meta.url);
  if (typeof fetch === 'function' && url.protocol !== 'file:') {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`No se pudo cargar ${relativePath} (${response.status}).`);
    }
    return response.json();
  }
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(url, 'utf-8');
  return JSON.parse(text);
}

/**
 * Carga y valida el catálogo inicial completo (prácticas de melodía, mixtas, armonía y repertorio
 * de jazz, tradicional/latinoamericano y guitarra clásica) desde sus archivos JSON.
 * @returns {Promise<Practice[]>} Lista combinada de instancias Practice (origin: "builtin").
 */
export async function loadBuiltinCatalog() {
  const [melodyList, harmonyList, pianoList, techniqueList, microList, grooveList, rockList, jazzRep, tradRep, classicalRep] = await Promise.all([
    readJsonFile('./catalog.json'),
    readJsonFile('./harmonyCatalog.json'),
    readJsonFile('./pianoCatalog.json'),
    readJsonFile('./techniqueCatalog.json'),
    readJsonFile('./microTechniqueCatalog.json'),
    readJsonFile('./grooveCatalog.json'),
    readJsonFile('./rockCatalog.json'),
    readJsonFile('./repertoireJazz.json'),
    readJsonFile('./repertoireTraditional.json'),
    readJsonFile('./repertoireClassical.json')
  ]);

  return [...melodyList, ...harmonyList, ...pianoList, ...techniqueList, ...microList, ...grooveList, ...rockList, ...jazzRep, ...tradRep, ...classicalRep].map(
    (item) => new Practice(item)
  );
}
