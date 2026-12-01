// "Leer en español" en los EPUB: cada capítulo se traduce justo antes de mostrarse.
//
// Se traduce cada "bloque" de texto (párrafo, título, ítem de lista…) por separado y se reemplaza
// solo lo que tiene adentro. Los bloques en sí quedan en el mismo lugar, así las posiciones a nivel
// de párrafo (por dónde iba el lector, marcadores) valen igual en inglés y en español.
import { EpubCFI, type Book } from 'epubjs';
import type { Subrayado } from './db';
import { traducirVarios } from './traductor';

export const SELECTOR_BLOQUES = 'p, h1, h2, h3, h4, h5, h6, li, dt, dd, blockquote, figcaption, caption, td, th, div, pre';
const NO_TRADUCIR = 'pre, code, script, style, svg, math';
export const ATRIBUTO_ORIGINAL = 'data-lecb-original';

const leer = (xhtml: string) => new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
const roto = (doc: Document) => doc.getElementsByTagName('parsererror').length > 0;

// Los bloques que se traducen: los que tienen texto y no tienen otro bloque adentro.
function bloques(doc: Document): Element[] {
  return [...doc.querySelectorAll(SELECTOR_BLOQUES)].filter(
    (b) =>
      !b.querySelector(SELECTOR_BLOQUES) &&
      !b.closest(NO_TRADUCIR) &&
      /\p{L}/u.test(b.textContent ?? ''),
  );
}

// El bloque que contiene un nodo (o el elemento más cercano, si no está dentro de ninguno).
function bloqueDe(nodo: Node, lista: Set<Element>): Element | null {
  let el: Element | null = nodo.nodeType === Node.ELEMENT_NODE ? (nodo as Element) : nodo.parentElement;
  const cercano = el;
  while (el && !lista.has(el)) el = el.parentElement;
  return el ?? cercano;
}

interface OpcionesCapitulo {
  cfiBase: string;
  subrayados: Subrayado[];
  prioridad?: number;
  alAvanzar?: (hechos: number, total: number) => void;
}

export async function traducirCapitulo(xhtml: string, { cfiBase, subrayados, prioridad = 0, alAvanzar }: OpcionesCapitulo) {
  const doc = leer(xhtml);
  if (roto(doc)) return xhtml; // si no se entiende el capítulo, se muestra como viene
  const lista = bloques(doc);
  const conjunto = new Set(lista);

  // Los subrayados (hechos sobre el original) se marcan en su párrafo.
  for (const s of subrayados) {
    if (!s.cfi.startsWith(`epubcfi(${cfiBase}!`)) continue;
    try {
      const rango = new EpubCFI(s.cfi).toRange(doc);
      const b = rango && bloqueDe(rango.startContainer, conjunto);
      if (b) b.setAttribute('data-lecb-subrayado', s.color);
    } catch {
      // un subrayado que no se ubica no impide traducir
    }
  }

  const originales = lista.map((b) => b.innerHTML);
  const traducidos = await traducirVarios(originales, { html: true, prioridad, alAvanzar });
  lista.forEach((b, i) => {
    b.setAttribute(ATRIBUTO_ORIGINAL, (b.textContent ?? '').replace(/\s+/g, ' ').trim());
    // La traducción viene como HTML: se arma aparte y se pasa al capítulo nodo por nodo.
    const armado = new DOMParser().parseFromString(`<body>${traducidos[i]}</body>`, 'text/html').body;
    b.replaceChildren(...[...armado.childNodes].map((n) => doc.importNode(n, true)));
  });
  doc.documentElement.setAttribute('lang', 'es');
  doc.documentElement.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:lang', 'es');
  return new XMLSerializer().serializeToString(doc);
}

interface SeccionLibro {
  index: number;
  url: string;
  cfiBase: string;
}

const seccion = (book: Book, cual: string | number) => book.spine.get(cual as string) as unknown as SeccionLibro | null;

// Traduce un capítulo de antemano (sin mostrarlo), para que al llegar ya esté listo.
export async function pretraducir(book: Book, indice: number) {
  const s = seccion(book, indice);
  if (!s) return;
  const doc = (await book.load(s.url)) as Document;
  // Mismo camino que al mostrarlo (epub.js lo pasa a texto y lo volvemos a leer), así los
  // párrafos quedan idénticos y la traducción guardada se reutiliza.
  const copia = leer(new XMLSerializer().serializeToString(doc.documentElement));
  if (roto(copia)) return;
  await traducirVarios(bloques(copia).map((b) => b.innerHTML), { html: true, prioridad: 10 });
}

// ¿La posición apunta adentro del texto (letra exacta) y no a un párrafo entero?
export const esCfiDeTexto = (cfi: string) => cfi.startsWith('epubcfi(') && /[:,]/.test(cfi.split('!')[1] ?? '');

// Pasa una posición exacta del texto ORIGINAL a la de su párrafo (que también vale traducido).
export async function cfiDeBloqueOriginal(book: Book, cfi: string): Promise<string> {
  if (!esCfiDeTexto(cfi)) return cfi;
  try {
    const s = seccion(book, cfi);
    if (!s) return cfi;
    const doc = (await book.load(s.url)) as Document;
    const rango = new EpubCFI(cfi).toRange(doc);
    const b = rango && bloqueDe(rango.startContainer, new Set(bloques(doc)));
    return b ? new EpubCFI(b, s.cfiBase).toString() : cfi;
  } catch {
    return cfi;
  }
}
