import { GoogleGenerativeAI } from '@google/generative-ai';
import { LLMProvider } from './base.js';

export class GeminiProvider extends LLMProvider {
  constructor({ apiKey, model = 'gemini-1.5-flash' }) {
    super();
    if (!apiKey) throw new Error('GEMINI_API_KEY required for gemini LLM');
    this._model = model;
    this._client = new GoogleGenerativeAI(apiKey);
  }

  get name() {
    return 'gemini';
  }

  _modelFor({ system, temperature = 0.1, maxTokens = 1024, json = false }) {
    return this._client.getGenerativeModel({
      model: this._model,
      systemInstruction: system || undefined,
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
        responseMimeType: json ? 'application/json' : 'text/plain',
      },
    });
  }

  async complete(opts) {
    const res = await this._modelFor(opts).generateContent(opts.prompt);
    return res.response.text();
  }

  async *stream(opts) {
    const res = await this._modelFor(opts).generateContentStream(opts.prompt);
    for await (const chunk of res.stream) {
      const text = chunk.text();
      if (text) yield text;
    }
  }
}
