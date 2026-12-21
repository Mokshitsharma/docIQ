# Product requirements

Author: Mokshit Sharma

## Problem

Contracts, invoices and compliance documents are hard to query. docIQ turns them into a searchable knowledge base with source-cited answers.

## Target user

People who review such documents. Further segmentation: TBD – needs owner input.

## Goals

- Upload, parse, chunk and embed documents.
- Answer questions with citations, and refuse out-of-scope ones.
- Extract risk and clause summaries.
- Keep configuration and data separate per workspace.

## Non-goals

TBD – needs owner input.

## Core features

- Workspaces with dynamic settings and query history.
- Lexical, vector and hybrid retrieval.
- Next.js UI for upload, chat and source viewing.
- Optional queue with BullMQ and Redis, and optional Chroma vector store.

## User flow

1. Create a workspace and tune its settings.
2. Upload a document and wait for ingestion.
3. Read the risk summary.
4. Ask questions and check the citations.

## Success criteria measurable from the repo

- `npm test` passes in `backend/`.
- `npm run eval:check` reproduces the committed results JSON.

## Open questions

- Accuracy with a real LLM has not been produced.
- Production targets: TBD – needs owner input.
