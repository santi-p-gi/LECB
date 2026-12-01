// Adivina el idioma de un texto contando palabras muy comunes. Alcanza para lo que necesitamos
// (español, inglés o portugués) cuando el libro no dice en qué idioma está.
export function adivinarIdioma(texto: string) {
  const t = ` ${texto.slice(0, 4000).toLowerCase().replace(/\s+/g, ' ')} `;
  const contar = (palabras: string[]) => palabras.reduce((n, w) => n + t.split(` ${w} `).length - 1, 0);
  const es = contar(['de', 'la', 'que', 'el', 'en', 'los', 'del', 'las', 'por', 'una']);
  const en = contar(['the', 'of', 'and', 'to', 'is', 'that', 'with', 'for', 'this', 'are']);
  const pt = contar(['não', 'uma', 'com', 'os', 'do', 'da', 'ao', 'são']);
  if (pt > es && pt > en) return 'pt';
  return en > es ? 'en' : 'es';
}

// El idioma que declara el libro, si es un código válido ("en", "en-US"…). Algunos traen "None" o "und".
export function idiomaDeclarado(valor: unknown): string | null {
  const v = String(valor ?? '').trim().toLowerCase();
  return /^[a-z]{2,3}(-|$)/.test(v) && !/^(none|und|mul|zxx)/.test(v) ? v.split('-')[0] : null;
}
