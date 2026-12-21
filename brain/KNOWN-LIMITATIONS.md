# Known limitations

Author: Mokshit Sharma

- The Next.js 16 upgrade has not been built.
- No LLM has been evaluated; published figures use the extractive fallback.
- All PDF text is attributed to page 1.
- Chroma, the queue, Gemini embeddings and the LLM providers are untested.
- There is no CI workflow.
- Uploaded originals sit on the container's disk; on a free Hugging Face Space they vanish on restart (chunks and answers stay in MongoDB, only the download link breaks).
