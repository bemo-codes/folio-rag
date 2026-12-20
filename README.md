# Folio · Ask questions about your documents

**[Try the interactive demo](https://bemo-codes.github.io/folio-rag/)** · [Run on Windows](#run-locally-on-windows) · [How retrieval works](#how-retrieval-works) · [Tests](#testing)

Folio lets you choose which documents a question should use, read a streamed answer, and open the cited passages to check the wording. The full application runs locally with Django, ChromaDB and Ollama.

## Try it in a minute

1. Open the [bike-share demo](https://bemo-codes.github.io/folio-rag/) and choose **Did the pilot meet its targets?**
2. Open a citation to compare the target with the recorded result.
3. Deselect **Trial results** and ask again. The brief still tells you what the team hoped to achieve. Can you verify what happened?

| | Browser demo | Local application |
|---|---|---|
| Documents | Three fictional samples | Your PDF, DOCX, TXT and Markdown files |
| Answers | Prewritten examples | Retrieval and model inference |
| History | Current tab until refresh or reset | Saved to your Django account |
| Setup | Open the link or the downloaded [HTML file](docs/index.html) | Python 3.11 and Ollama for the default setup |

## How retrieval works

1. **Index files.** Folio extracts text, splits it into overlapping passages and embeds them with Sentence Transformers (`all-MiniLM-L6-v2`). ChromaDB stores the vectors with document and account identifiers.
2. **Choose the evidence.** Django checks ownership of the selected documents. Specific questions use semantic search within that scope. For a single-document overview, Folio samples passages across the file so the opening paragraphs do not dominate the summary.
3. **Generate an answer.** Ollama or an OpenAI-compatible service receives the question and retrieved context. Open a source chip to read the passage behind a citation.

### What happens when evidence is missing?

An early test asked for a résumé author's favourite food. The model invented a quote and attached a real citation. That failure motivated a stricter path for prompts such as “Answer only if explicitly mentioned.”

For these prompts, [the evidence check](assistant/services/evidence.py) accepts only a complete sentence or line that matches a retrieved passage after whitespace and quotation normalization. If verification fails, Folio replies “I couldn't verify that in the retrieved passages.” Matching text can still be irrelevant, and ordinary summaries can still contain errors.

**Privacy boundary:** Folio scopes files, conversations, and vector search to an account. If `LLM_PROVIDER=openai` is selected, the retrieved passages, question and potentially recent conversation history are sent to the configured model provider for generation. With Ollama, they are sent to the Ollama server configured in `OLLAMA_BASE_URL`. Review that provider's data handling terms before using confidential material. A shared public Ollama endpoint should never be exposed without authentication and network restrictions.

## Code guide

| Area | Entry point |
|---|---|
| Account and document records | [Django models](assistant/models.py) |
| Request handling and permissions | [Views](assistant/views.py) |
| Extraction, retrieval and generation | [RAG engine](assistant/services/rag_engine.py) |
| Chat, document selection and citations | [Workspace JavaScript](static/js/dashboard.js) |
| Windows setup and startup checks | [Launcher](start_folio.py) |

## Run locally on Windows

### Quick start

Install Python 3.11 with the Python launcher and [Ollama for Windows](https://ollama.com/download/windows). Open Ollama once. Clone or extract the project to a writable folder, then double-click **Start-Folio.cmd** beside manage.py. For a fresh checkout with Git installed, run these commands in CMD.

```cmd
git clone --branch feature/folio-v2 https://github.com/bemo-codes/folio-rag.git
cd folio-rag
Start-Folio.cmd
```

- On a fresh clone the launcher creates venv, installs requirements, and creates .env with a random secret. It asks before pulling a missing language model. Allow time, internet access and disk space for the downloads. The embedding model downloads separately on first indexing.
- Existing installations use RAGenv, venv or .venv in that order. Existing .env files are preserved. The launcher does not upgrade existing packages. It checks installed package names and model availability, but cannot guarantee native libraries load or that inference succeeds.
- The launcher runs Django checks and SQLite migrations, starts the local development server and opens http://127.0.0.1:8000 after its health check succeeds. Keep CMD open. Stop with Ctrl+C before starting another copy.
- Use the manual setup for a different environment name, PostgreSQL or hosted providers. For a busy port, stop your earlier server. For a model connection error, check ollama list and OLLAMA_BASE_URL. Do not start a second Ollama server.

### Manual setup in Windows CMD

#### 1. Create a virtual environment

```cmd
py -3.11 -m venv venv
call venv\Scripts\activate.bat
```

#### 2. Install dependencies

```cmd
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

`sentence-transformers` installs PyTorch as a dependency. The first indexing request downloads the `all-MiniLM-L6-v2` embedding model, so the first run needs internet access and may take longer than later runs.

#### 3. Configure environment variables

```cmd
if not exist .env copy .env.example .env
```

Set a unique SECRET_KEY in a newly copied .env file. Django loads the file automatically.

For local Ollama, the default values are already set. Keep `LLM_PROVIDER=ollama` and `OLLAMA_BASE_URL=http://localhost:11434`.

#### 4. Install and start Ollama

Open Ollama and run ollama list first. If the model is missing, run:

```cmd
ollama pull llama3.2:1b
ollama list
```

Keep the Ollama application/service running while using Folio. Test the model once with:

```cmd
ollama run llama3.2:1b
```

Enter a small test prompt, then type `/bye` to exit.

#### 5. Create the database tables and start Django

```cmd
python manage.py migrate
python manage.py test assistant
python manage.py runserver
```

Open **http://127.0.0.1:8000**. Create a normal account from the sign-up page to use the workspace. The superuser is only needed for the Django admin at `/admin/`.

For local development, Django uses SQLite. Uploaded files go into `media/`, Chroma vectors go into `folio_chroma_db/`, and model cache files go into `model_cache/` (or the Hugging Face default cache if `HF_HOME` is not set).

## Testing

Run these checks from the project root with your virtual environment active.

```cmd
python manage.py check
python manage.py test assistant
```

The suite covers account boundaries, source selection, evidence checks, streaming, conversation tools and launcher behavior. Some tests substitute model responses. To check real inference, upload a short document with a known fact, ask about it and inspect the citation. Then ask about a missing fact with “Answer only if explicitly mentioned” and check that Folio declines.

## Use a hosted language model

A cloud deployment cannot reach `localhost:11434` on your personal computer. `localhost` inside the deployed service refers to that service itself, not your laptop. For a hosted deployment, choose one of these approaches:

**Option A: OpenAI-compatible API**

Set these environment variables on the hosting provider:

```env
LLM_PROVIDER=openai
OPENAI_API_KEY=your-provider-api-key
OPENAI_MODEL=your-available-chat-model
# Optional for compatible providers such as a gateway:
OPENAI_BASE_URL=https://your-provider-compatible-endpoint/v1
```

The configured provider must support the OpenAI Chat Completions API. Check its current model name and endpoint in that provider's documentation. API usage may incur charges.

**Option B: Remote Ollama**

Set `LLM_PROVIDER=ollama`, `OLLAMA_BASE_URL` to the private network address of your Ollama service, and `OLLAMA_MODEL` to an installed model. Keep the endpoint private or protected with authentication, firewall rules, and TLS. Do not expose an unauthenticated Ollama port to the public internet.

## Optional paid hosting on Render

The repository includes `render.yaml` for a starting deployment. The deployment build installs `requirements-deploy.txt`, which adds Gunicorn; the local `requirements.txt` avoids that Unix-only server dependency so Windows development remains straightforward. It provisions a web service, PostgreSQL, and a persistent disk for uploaded files, ChromaDB, and the embedding-model cache.

1. Push the project to a GitHub repository.
2. In Render, create a **Blueprint** and connect that repository.
3. Review the services and plans in `render.yaml`, then apply the Blueprint. The web service and database require paid resources; the persistent disk is intentional because a disposable filesystem would lose user files and vector indexes.
4. In the web service environment, set a valid `OPENAI_API_KEY`. Choose a model available to your provider by changing `OPENAI_MODEL`. Or switch to a secured remote Ollama endpoint as described above.
5. After the first deploy, open the service URL and create your account. Use the Render Shell to run `python manage.py createsuperuser` only if you need admin access.
6. Test registration, sign-in, upload, question answering, conversation history, document deletion, and a second user account to confirm account separation.

The included Render build script installs requirements, collects static assets, and applies database migrations. Gunicorn is configured with one worker because this starter deployment keeps ChromaDB and the embedding model on one persistent service disk. Scale-out needs a shared production vector database and a separate embedding/inference service; do not simply add web workers and assume local Chroma storage becomes distributed.

For another host, provide the same environment variables, a persistent `MEDIA_ROOT`, a persistent `CHROMA_PATH`, a PostgreSQL `DATABASE_URL`, and a WSGI server. Use:

```bash
./scripts/build.sh
gunicorn ragassistant.wsgi:application --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 300
```

## Moving from the earlier Flask version

This is a new Django data layer, not an in-place database upgrade. The Flask app did not have user accounts, so its existing Chroma vectors cannot be assigned safely to a new account automatically. Keep your original source documents, create a Folio account, and upload those files again. Folio uses a separate `folio_chroma_db/` directory and a new collection; do not point it at the old Chroma folder during the first setup. Existing Flask chat history is not migrated.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `SECRET_KEY` | Django signing key. Set a unique secret in production. | Local-only fallback |
| `DEBUG` | Development mode. Must be `false` in production. | `true` |
| `ALLOWED_HOSTS` | Comma-separated host names. | `localhost,127.0.0.1` |
| `DATABASE_URL` | PostgreSQL URL. If absent, SQLite is used. | SQLite |
| `MEDIA_ROOT` | Persistent uploaded-file directory. | `./media` |
| `CHROMA_PATH` | Persistent ChromaDB directory. | `./folio_chroma_db` |
| `HF_HOME` | Hugging Face model cache directory. | Hugging Face default |
| `EMBEDDING_MODEL` | Sentence Transformers model. | `all-MiniLM-L6-v2` |
| `RAG_MAX_DISTANCE` | Maximum cosine distance accepted as a useful match. | `0.95` |
| `LLM_PROVIDER` | `ollama` or `openai`. | `ollama` |
| `OLLAMA_BASE_URL` | Ollama server URL. | `http://localhost:11434` |
| `OLLAMA_MODEL` | Installed Ollama model name. | `llama3.2:1b` |
| `OPENAI_API_KEY` | API key for OpenAI-compatible provider. | Empty |
| `OPENAI_BASE_URL` | Optional compatible API endpoint. | Provider default |
| `OPENAI_MODEL` | Chat model name for hosted API. | `gpt-4o-mini` |
| `MAX_UPLOAD_SIZE_MB` | Maximum size per file. | `20` |
| `MAX_UPLOAD_BATCH_MB` | Maximum combined upload request. | `50` |

## Important limitations and production notes

- Scanned/image-only PDFs are not OCR-processed. Upload a text-based PDF or run OCR before adding it.
- DOCX tables and document paragraphs are extracted; complex page layout, charts, and embedded images are not interpreted.
- Retrieval quality depends on source text, chunking, embedding similarity, and the configured distance threshold.
- The default `llama3.2:1b` model is small. It is useful for local testing, but larger capable models generally produce stronger answers at higher compute cost.
- Model output can still be wrong. Source chips help trace answers, but they are not a substitute for checking important claims.
- User uploads are untrusted input. The app restricts extensions and size, but a public production service should add malware scanning, rate limiting, email verification, abuse monitoring, backups, and a data-retention policy.
- A persistent disk is not a backup. Back up PostgreSQL, uploaded files, and the Chroma directory together.
- Run Django's deployment checks before production launch:

```cmd
python manage.py check --deploy
```

See the [Django deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/) and [Render's Django deployment guide](https://render.com/docs/deploy-django).

## Author

**Shivam Ramesh Kurlekar**  
GitHub: [@bemo-codes](https://github.com/bemo-codes)

## License

MIT. See [LICENSE](LICENSE).
