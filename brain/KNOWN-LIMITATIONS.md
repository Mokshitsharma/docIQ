# Known limitations

Author: Mokshit Sharma

- No LLM has been evaluated; published figures use the extractive fallback.
- Chroma, the queue, Gemini embeddings and the LLM providers are untested.
- There is no CI workflow.
- Uploaded originals sit on the container's disk; on a free Hugging Face Space they vanish on restart (chunks and answers stay in MongoDB, only the download link breaks).
- The frontend builds on Next.js 16 with React 18, which Next.js 16 marks as deprecated (React 19 needed before Next.js 17).
