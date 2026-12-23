import { LLMProvider } from './base.js';

/**
 * Works with any OpenAI-compatible /chat/completions endpoint:
 * OpenAI, Groq, Together, OpenRouter, local vLLM/Ollama, etc.
 */
export class OpenAICompatibleProvider extends LLMProvider {
  constructor({ apiKey, baseUrl, model, label = 'openai', timeoutMs = 30_000 }) {
    super();
    if (!apiKey) throw new Error(`API key required for ${label} LLM`);
    this._apiKey = apiKey;
    this._baseUrl = baseUrl.replace(/\/$/, '');
    this._model = model;
    this._label = label;
    this._timeoutMs = timeoutMs;
  }

  get name() {
    return this._label;
  }

  async _request({ system, prompt, temperature = 0.1, maxTokens = 1024, json = false }, stream) {
    const body = {
      model: this._model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: prompt },
      ],
    };
    // Reasoning models spend output tokens on thinking first; keep that short so the answer fits.
    if (/gpt-oss/.test(this._model)) body.reasoning_effort = 'low';
    if (json) body.response_format = { type: 'json_object' };
    if (stream) body.stream = true;

    const res = await fetch(`${this._baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this._apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this._timeoutMs),
    });

    if (!res.ok) {
      const text = await res.text();
      throw Object.assign(new Error(`${this._label} LLM ${res.status}: ${text.slice(0, 500)}`), {
        llmStatus: res.status,
        retryAfterS: Number(res.headers.get('retry-after')) || undefined,
      });
    }
    return res;
  }

  async complete(opts) {
    const data = await (await this._request(opts, false)).json();
    return data.choices?.[0]?.message?.content ?? '';
  }

  /** Text deltas as the model produces them (Server-Sent Events, "data: {json}" lines, then "data: [DONE]"). */
  async *stream(opts) {
    const res = await this._request(opts, true);
    const decoder = new TextDecoder();
    let buf = '';
    let finished = false;
    for await (const bytes of res.body) {
      buf += decoder.decode(bytes, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        const event = JSON.parse(data);
        if (event.error) throw new Error(`${this._label} LLM stream: ${String(event.error.message || 'error').slice(0, 500)}`);
        const choice = event.choices?.[0];
        if (choice?.delta?.content) yield choice.delta.content;
        if (choice?.finish_reason) finished = true;
      }
    }
    // A dropped connection must not pass off half an answer as a complete one.
    if (!finished) throw new Error(`${this._label} LLM stream ended early`);
  }
}
