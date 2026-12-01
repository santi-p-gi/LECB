// Tipos mínimos del motor Bergamot (bergamot-translator.js), solo lo que usa LECB.
export class TranslatorBacking {
  constructor(options?: object);
}
export class BatchTranslator {
  constructor(options?: { workers?: number; batchSize?: number; pivotLanguage?: string | null }, backing?: TranslatorBacking);
  translate(pedido: { from: string; to: string; text: string; html?: boolean; priority?: number }): Promise<{ target: { text: string } }>;
  delete(): void;
}
