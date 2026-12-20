# Folio | Document RAG Assistant

Folio is a full-stack document question-answering app built with **Django**, **ChromaDB**, **Sentence Transformers**, and **Ollama or an OpenAI-compatible language model**. It turns uploaded files into a private, searchable knowledge library and keeps the conversations used to explore that library.

The interface is intentionally closer to a calm document workspace than a generic chatbot. Answers are written to be direct and readable, use evidence from retrieved passages, and show which document passages informed the response.

## Try the interactive demo

After cloning, open [docs/index.html](docs/index.html) in a browser. Select **Did the pilot meet its targets?** and click a citation to check the answer against the original passage. Deselect **Trial results** and ask again to see how the available evidence changes.

The demo runs offline with three fictional bike-share documents and prewritten answers. It requires no account, Python installation, or model download. To upload your own files and run live retrieval and generation, follow the local setup below.

## What it does

- User registration, sign-in, and sign-out with Django authentication.
- Private document libraries. Vector retrieval is filtered by the logged-in user's ID, and every document or conversation endpoint checks ownership.
- Upload PDF, DOCX, TXT, and Markdown files (20 MB per file by default, 50 MB per batch).
- Extract text, split it into overlapping passages, generate normalized embeddings with `all-MiniLM-L6-v2`, and save vectors in persistent ChromaDB.
- Ask questions using retrieved passages, with source chips shown under the answer.
- Save conversations and reload previous chats.
- Delete documents and their corresponding vectors, or delete a conversation.
- Responsive HTML, CSS, and vanilla JavaScript frontend. No React or Node build step.
- SQLite for local development and PostgreSQL for production.
- WhiteNoise static serving, Gunicorn, environment-based configuration, and a Render Blueprint.

## Architecture

```text
Browser (HTML / CSS / vanilla JavaScript)
                  |
                  v
          Django application
       /          |             \
 Authentication  PostgreSQL/     API views
                  SQLite           |
                              RAG service layer
                              /            \
                    Sentence Transformers  ChromaDB
                              |
                        retrieved passages
                              |
                       Ollama / OpenAI API
                              |
                         answer + sources
```

**Privacy boundary:** Folio scopes files, conversations, and vector search to an account. If `LLM_PROVIDER=openai` is selected, the retrieved passages and question are sent to the configured model provider for generation. With Ollama, they are sent to the Ollama server configured in `OLLAMA_BASE_URL`. Review that provider's data handling terms before using confidential material. A shared public Ollama endpoint should never be exposed without authentication and network restrictions.

## Project structure

```text
Local-RAG-Assistant/
├── assistant/
│   ├── migrations/
│   ├── services/rag_engine.py
│   ├── models.py
│   ├── views.py
│   ├── forms.py
│   ├── urls.py
│   └── admin.py
├── ragassistant/
│   ├── settings.py
│   ├── urls.py
│   ├── asgi.py
│   └── wsgi.py
├── templates/
│   ├── assistant/dashboard.html
│   ├── registration/login.html
│   └── registration/signup.html
├── static/css/app.css
├── static/js/dashboard.js
├── scripts/build.sh
├── manage.py
├── requirements.txt
├── requirements-deploy.txt
├── render.yaml
└── .env.example
```

## Run locally on Windows

### Quick start

Install Python 3.11 with the Python launcher and [Ollama for Windows](https://ollama.com/download/windows). Open Ollama once. Clone or extract the project to a writable folder, then double-click **Start-Folio.cmd** beside manage.py. You can also run it from CMD.

```cmd
Start-Folio.cmd
```

- On a fresh clone the launcher creates venv, installs requirements, and creates .env with a random secret. It asks before pulling a missing language model. Allow time, internet access and disk space for the downloads. The embedding model downloads separately on first indexing.
- Existing installations use RAGenv, venv or .venv in that order. Existing .env files are preserved. The launcher does not upgrade existing packages. It checks installed package names and model availability, but cannot guarantee native libraries load or that inference succeeds.
- The launcher runs Django checks and SQLite migrations, starts the local development server and opens http://127.0.0.1:8000 after its health check succeeds. Keep CMD open. Stop with Ctrl+C before starting another copy.
- Use the manual setup for a different environment name, PostgreSQL or hosted providers. For a busy port, stop your earlier server. For a model connection error, check ollama list and OLLAMA_BASE_URL. Do not start a second Ollama server.

### Manual setup in Windows CMD

For a new project environment run

```cmd
py -3.11 -m venv venv
call venv\Scripts\activate.bat
```

### 2. Install dependencies

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

`sentence-transformers` installs PyTorch as a dependency. The first indexing request downloads the `all-MiniLM-L6-v2` embedding model, so the first run needs internet access and may take longer than later runs.

### 3. Configure environment variables

```cmd
if not exist .env copy .env.example .env
```

Set a unique SECRET_KEY in a newly copied .env file. Django loads the file automatically.

For local Ollama, the default values are already set. Keep `LLM_PROVIDER=ollama` and `OLLAMA_BASE_URL=http://localhost:11434`.

### 4. Install and start Ollama

Open Ollama and run ollama list first. If the model is missing, run:

```bash
ollama pull llama3.2:1b
ollama list
```

Keep the Ollama application/service running while using Folio. Test the model once with:

```bash
ollama run llama3.2:1b
```

Enter a small test prompt, then type `/bye` to exit.

### 5. Create the database tables and start Django

```bash
python manage.py migrate
python manage.py test assistant
python manage.py runserver
```

Open **http://127.0.0.1:8000**. Create a normal account from the sign-up page to use the workspace. The superuser is only needed for the Django admin at `/admin/`.

For local development, Django uses SQLite. Uploaded files go into `media/`, Chroma vectors go into `folio_chroma_db/`, and model cache files go into `model_cache/` (or the Hugging Face default cache if `HF_HOME` is not set).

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

## Deploy to Render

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

```bash
python manage.py check --deploy
```

See the [Django deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/) and [Render's Django deployment guide](https://render.com/docs/deploy-django).

## Author

**Shivam Ramesh Kurlekar**  
GitHub: [@bemo-codes](https://github.com/bemo-codes)

## License

MIT. See [LICENSE](LICENSE).
