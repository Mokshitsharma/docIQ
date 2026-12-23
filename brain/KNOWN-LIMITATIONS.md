# Known limitations

Author: Mokshit Sharma

- No LLM has been evaluated; published figures use the extractive fallback.
- The queue, Gemini embeddings and the live LLM providers are untested. Chroma and the OpenAI-compatible streaming client are tested only against local stand-ins.
- The citation check is lexical: it cannot see a reversed meaning.
- The query-coverage gate was tuned on 800-token chunks of long documents. In a short document it can refuse a question the text answers.
- The injection rules catch 10% (6 of 60) of the attacks in the `deepset/prompt-injections` test split.
- Uploaded originals sit on the container's disk; on a free Hugging Face Space they vanish on restart (chunks and answers stay in MongoDB, only the download link breaks).
- The frontend builds on Next.js 16 with React 18, which Next.js 16 marks as deprecated (React 19 needed before Next.js 17).
