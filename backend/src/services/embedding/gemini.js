import { GoogleGenerativeAI } from '@google/generative-ai';
import { EmbeddingProvider, l2normalize } from './base.js';

const DIM = 768; // Google recommends 768, 1536 or 3072; the smallest keeps chunks light in MongoDB
const MAX_BATCH = 100; // the API refuses larger batches

export class GeminiEmbeddingProvider extends EmbeddingProvider {
  constructor({ apiKey, model = 'gemini-embedding-2' }) {
    super();
    if (!apiKey) throw new Error('GEMINI_API_KEY required for gemini embeddings');
    this._model = model;
    this._client = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model });
  }

  get name() {
    return 'gemini';
  }

  get dim() {
    return DIM;
  }

  async embed(texts) {
    const out = [];
    for (let i = 0; i < texts.length; i += MAX_BATCH) {
      const requests = texts
        .slice(i, i + MAX_BATCH)
        .map((t) => ({ content: { role: 'user', parts: [{ text: t }] }, outputDimensionality: DIM }));
      const { embeddings } = await this._client.batchEmbedContents({ requests });
      if (embeddings?.length !== requests.length) {
        throw new Error(`Gemini returned ${embeddings?.length ?? 0} embeddings for ${requests.length} texts`);
      }
      out.push(...embeddings.map((e) => l2normalize(e.values)));
    }
    return out;
  }
}
