// Traductor de inglés a español que funciona DENTRO del dispositivo: el texto del libro nunca
// sale a internet. Usa Bergamot, el motor de las traducciones de Firefox (código y modelos de
// Mozilla, licencia MPL 2.0), con el modelo inglés→español que usa Firefox hoy.
//
// Se descarga una sola vez (≈ 31 MB) cuando el lector lo pide, queda guardado en el navegador
// (caché "lecb-traductor") y a partir de ahí funciona sin internet.
// Lo ya traducido se guarda aparte (base "lecb-traducciones"): releer no vuelve a traducir.
import { openDB } from 'idb';
import { BatchTranslator, TranslatorBacking } from './vendor/bergamot-translator.js';

const BASE = '/traductor/v1';
const CACHE = 'lecb-traductor';
const VERSION_MODELO = 'enes-2025'; // si cambia el modelo, las traducciones guardadas no sirven

interface Archivo {
  ruta: string;
  bytes: number;
  sha256?: string; // solo los binarios (los .js pueden cambiar de fin de línea al publicarse)
}

const MODELO: Record<'model' | 'shortlist' | 'vocab', Archivo> = {
  model: { ruta: 'en-es/model.enes.dat', bytes: 22698792, sha256: 'fe4025fde24a4d5f80533cfb7acd53d0eb7f194dfc2d8f427f0d4563cfb6ac06' },
  shortlist: { ruta: 'en-es/lex.enes.dat', bytes: 2265250, sha256: '37a067966f28ff0ba430fddb7412bc5b07afa2cd2fd5a46d9ad74045a1a06380' },
  vocab: { ruta: 'en-es/vocab.enes.dat', bytes: 409312, sha256: 'ae2760c04bc6eb5362b16e5c2f145c376bb04bac421c33ba3c0766805e6f03b3' },
};
const ARCHIVOS: Archivo[] = [
  ...Object.values(MODELO),
  { ruta: 'worker/bergamot-translator-worker.wasm', bytes: 5174294, sha256: '95a2b58dd6773bf1b3f345d71f9149928b9f75f4ec9c9064c0b3e42c298671b2' },
  { ruta: 'worker/bergamot-translator-worker.js', bytes: 80474 },
  { ruta: 'worker/translator-worker.js', bytes: 17191 },
];
export const BYTES_DESCARGA = ARCHIVOS.reduce((t, a) => t + a.bytes, 0);

// Por ahora, solo de inglés a español.
export const esIngles = (idioma: string | null | undefined) => /^en\b/i.test(idioma ?? '');

/* ---------- descarga (una sola vez) ---------- */

const url = (a: Archivo) => `${BASE}/${a.ruta}`;

export async function traductorDescargado(): Promise<boolean> {
  try {
    const cache = await caches.open(CACHE);
    const presentes = await Promise.all(ARCHIVOS.map((a) => cache.match(url(a))));
    return presentes.every(Boolean);
  } catch {
    return false; // sin Cache Storage (por ejemplo, una ventana privada muy restringida)
  }
}

async function sha256(datos: ArrayBuffer) {
  const resumen = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(resumen)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let descargando: Promise<void> | null = null;
const avisosDescarga = new Set<(fraccion: number) => void>();

// Descarga lo que falte, avisando el avance (de 0 a 1). Si ya hay una descarga en curso, se suma a esa.
export function descargarTraductor(alAvanzar?: (fraccion: number) => void): Promise<void> {
  if (alAvanzar) avisosDescarga.add(alAvanzar);
  descargando ??= (async () => {
    const cache = await caches.open(CACHE);
    const recibidos = new Map<string, number>();
    const avisar = () => {
      const total = [...recibidos.values()].reduce((t, b) => t + b, 0);
      for (const f of avisosDescarga) f(Math.min(1, total / BYTES_DESCARGA));
    };
    await Promise.all(
      ARCHIVOS.map(async (a) => {
        if (await cache.match(url(a))) {
          recibidos.set(a.ruta, a.bytes);
          return avisar();
        }
        const respuesta = await fetch(url(a), { cache: 'no-store' });
        if (!respuesta.ok || !respuesta.body) throw new Error(`No se pudo descargar ${a.ruta}: ${respuesta.status}`);
        // Leemos de a pedazos para mostrar el avance.
        const lector = respuesta.body.getReader();
        const partes: Uint8Array[] = [];
        let bytes = 0;
        for (;;) {
          const { done, value } = await lector.read();
          if (done) break;
          partes.push(value);
          bytes += value.length;
          recibidos.set(a.ruta, Math.min(bytes, a.bytes));
          avisar();
        }
        const datos = await new Blob(partes as BlobPart[]).arrayBuffer();
        if (a.sha256 && (await sha256(datos)) !== a.sha256) throw new Error(`${a.ruta} llegó dañado`);
        const tipo = a.ruta.endsWith('.wasm') ? 'application/wasm' : a.ruta.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
        await cache.put(url(a), new Response(datos, { headers: { 'Content-Type': tipo } }));
      }),
    );
  })().finally(() => {
    descargando = null;
    avisosDescarga.clear();
  });
  return descargando;
}

// Para liberar espacio: borra el traductor (se puede volver a descargar).
export async function borrarTraductor() {
  apagarMotor();
  await caches.delete(CACHE);
}

/* ---------- el motor ---------- */

async function leerModelo(a: Archivo): Promise<ArrayBuffer> {
  const cache = await caches.open(CACHE);
  const respuesta = (await cache.match(url(a))) ?? (await fetch(url(a)));
  if (!respuesta.ok || !respuesta.body) throw new Error(`Falta ${a.ruta}`);
  return new Response(respuesta.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// El motor original busca los modelos en internet (en servidores de Mozilla). Este los saca
// de los archivos que ya bajamos desde lecb.ar.
class ModeloLocal extends TranslatorBacking {
  async loadModelRegistery() {
    return [{ from: 'en', to: 'es', files: {} }];
  }
  async loadTranslationModel() {
    const [model, shortlist, vocab] = await Promise.all([MODELO.model, MODELO.shortlist, MODELO.vocab].map(leerModelo));
    return { model, shortlist, vocabs: [vocab], qualityModel: null, config: {} };
  }
}

let motor: BatchTranslator | null = null;
function obtenerMotor() {
  // Un solo hilo de trabajo: cada hilo carga su propia copia del modelo (≈ 60 MB de memoria).
  motor ??= new BatchTranslator({ workers: 1, batchSize: 8, pivotLanguage: null }, new ModeloLocal({ pivotLanguage: null }));
  return motor;
}

function apagarMotor() {
  motor?.delete();
  motor = null;
}

/* ---------- traducciones guardadas ---------- */

const baseGuardadas = () =>
  openDB('lecb-traducciones', 1, {
    upgrade(db) {
      db.createObjectStore('textos');
    },
  });
let base: ReturnType<typeof baseGuardadas> | null = null;
const clave = (texto: string, html: boolean) => `${VERSION_MODELO}|${html ? 'h' : 't'}|${texto}`;

async function buscarGuardadas(claves: string[]): Promise<(string | undefined)[]> {
  try {
    base ??= baseGuardadas();
    const tx = (await base).transaction('textos');
    return await Promise.all(claves.map((c) => tx.store.get(c) as Promise<string | undefined>));
  } catch {
    return claves.map(() => undefined);
  }
}

async function guardar(pares: [string, string][]) {
  if (!pares.length) return;
  try {
    base ??= baseGuardadas();
    const tx = (await base).transaction('textos', 'readwrite');
    await Promise.all([...pares.map(([c, t]) => tx.store.put(t, c)), tx.done]);
  } catch {
    // sin espacio: la próxima vez se traduce de nuevo, no pasa nada
  }
}

/* ---------- traducir ---------- */

interface Opciones {
  html?: boolean; // el texto trae etiquetas (<em>, <a>…) que hay que conservar
  prioridad?: number; // más bajo = antes (lo que se está leyendo va primero)
  alAvanzar?: (hechos: number, total: number) => void;
}

// Traduce varios textos (por ejemplo, todos los párrafos de un capítulo).
export async function traducirVarios(textos: string[], { html = false, prioridad = 0, alAvanzar }: Opciones = {}): Promise<string[]> {
  const claves = textos.map((t) => clave(t, html));
  const resultado = await buscarGuardadas(claves);
  let hechos = resultado.filter((r) => r !== undefined).length;
  alAvanzar?.(hechos, textos.length);
  const nuevos: [string, string][] = [];
  const traductor = obtenerMotor();
  await Promise.all(
    textos.map(async (texto, i) => {
      if (resultado[i] !== undefined) return;
      const r = await traductor.translate({ from: 'en', to: 'es', text: texto, html, priority: prioridad });
      resultado[i] = r.target.text;
      nuevos.push([claves[i], r.target.text]);
      alAvanzar?.(++hechos, textos.length);
    }),
  );
  await guardar(nuevos);
  return resultado as string[];
}

export async function traducir(texto: string, opciones: Opciones = {}) {
  return (await traducirVarios([texto], opciones))[0];
}
