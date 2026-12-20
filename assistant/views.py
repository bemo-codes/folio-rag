from uuid import UUID
import json
import logging
from functools import wraps
from pathlib import Path

from django.conf import settings
from django.contrib import messages
from django.contrib.auth import login, logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import AuthenticationForm
from django.core import signing
from django.db import transaction
from django.http import Http404, JsonResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_GET, require_POST, require_http_methods
from django.views.decorators.csrf import ensure_csrf_cookie

from .forms import SignUpForm
from .models import Conversation, Document, Message

logger = logging.getLogger(__name__)
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md"}


def get_engine():
    # Delay importing PyTorch, ChromaDB, and model libraries until a RAG action is requested.
    from .services.rag_engine import get_rag_engine
    return get_rag_engine()


def api_login_required(view_function):
    @wraps(view_function)
    def wrapper(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return JsonResponse({"error": "Your session has expired. Sign in again."}, status=401)
        return view_function(request, *args, **kwargs)
    return wrapper


def read_json(request):
    try:
        return json.loads(request.body.decode("utf-8") or "{}")
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ValueError("The request body must contain valid JSON.")


@ensure_csrf_cookie
@login_required
def dashboard(request):
    return render(request, "assistant/dashboard.html", {"hosted": settings.LLM_PROVIDER == "openai"})


def login_view(request):
    if request.user.is_authenticated:
        return redirect("dashboard")
    form = AuthenticationForm(request, data=request.POST or None)
    if request.method == "POST" and form.is_valid():
        login(request, form.get_user())
        next_url = request.POST.get("next") or request.GET.get("next")
        if next_url and url_has_allowed_host_and_scheme(
            next_url,
            allowed_hosts={request.get_host()},
            require_https=request.is_secure(),
        ):
            return redirect(next_url)
        return redirect("dashboard")
    return render(request, "registration/login.html", {"form": form})


def signup_view(request):
    if request.user.is_authenticated:
        return redirect("dashboard")
    form = SignUpForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        user = form.save()
        login(request, user)
        messages.success(request, "Your workspace is ready.")
        return redirect("dashboard")
    return render(request, "registration/signup.html", {"form": form})


@require_POST
def logout_view(request):
    logout(request)
    return redirect("login")


@require_GET
def healthz(request):
    # Public, lightweight endpoint for the hosting platform's process health check.
    return JsonResponse({"status": "ok"})


@require_GET
@api_login_required
def api_health(request):
    try:
        docs = Document.objects.filter(owner=request.user, status=Document.Status.READY)
        return JsonResponse({
            "status": "ok",
            "documents": docs.count(),
            "chunks": sum(d.chunk_count for d in docs.only("chunk_count")),
            "provider": settings.LLM_PROVIDER,
            "model": settings.OLLAMA_MODEL if settings.LLM_PROVIDER == "ollama" else settings.OPENAI_MODEL,
        })
    except Exception:
        logger.exception("Health check failed")
        return JsonResponse({"status": "error", "error": "The workspace could not be checked."}, status=503)


@require_GET
@api_login_required
def api_documents(request):
    items = Document.objects.filter(owner=request.user).values(
        "id", "original_name", "file_size", "status", "chunk_count", "error_message", "created_at"
    )
    documents = [
        {
            "id": str(item["id"]),
            "name": item["original_name"],
            "size": item["file_size"],
            "status": item["status"],
            "chunks": item["chunk_count"],
            "error": item["error_message"],
            "created_at": item["created_at"].isoformat(),
        }
        for item in items
    ]
    return JsonResponse({"documents": documents})


@require_POST
@api_login_required
def api_upload(request):
    uploads = request.FILES.getlist("files")
    if not uploads:
        return JsonResponse({"error": "Choose at least one document to add."}, status=400)

    total_size = sum(upload.size for upload in uploads)
    max_file_size = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    max_batch_size = settings.MAX_UPLOAD_BATCH_MB * 1024 * 1024
    if total_size > max_batch_size:
        return JsonResponse({
            "error": f"The selected files exceed the {settings.MAX_UPLOAD_BATCH_MB} MB total upload limit."
        }, status=413)

    indexed, errors = [], []
    for uploaded in uploads:
        original_name = Path(uploaded.name.replace("\\", "/")).name[:255]
        extension = Path(original_name).suffix.lower()
        if extension not in ALLOWED_EXTENSIONS:
            errors.append(f"{original_name}: use PDF, DOCX, TXT, or MD files.")
            continue
        if uploaded.size <= 0:
            errors.append(f"{original_name}: the file is empty.")
            continue
        if uploaded.size > max_file_size:
            errors.append(f"{original_name}: the per-file limit is {settings.MAX_UPLOAD_SIZE_MB} MB.")
            continue

        document = Document(
            owner=request.user,
            original_name=original_name,
            file_size=uploaded.size,
            status=Document.Status.PROCESSING,
        )
        try:
            document.file.save(original_name, uploaded, save=True)
            chunks = get_engine().index_document(
                document.file.path,
                document.original_name,
                request.user.id,
                document.id,
            )
            document.status = Document.Status.READY
            document.chunk_count = chunks
            document.indexed_at = timezone.now()
            document.save(update_fields=["status", "chunk_count", "indexed_at"])
            indexed.append({"id": str(document.id), "name": document.original_name, "chunks": chunks})
        except ValueError as error:
            logger.info("Document rejected during indexing: %s", error)
            try:
                get_engine().delete_document(document.id, request.user.id)
            except Exception:
                logger.exception("Vector cleanup failed for document %s", document.id)
            document.file.delete(save=False)
            document.delete()
            errors.append(f"{original_name}: {str(error)[:220]}")
        except Exception:
            logger.exception("Document indexing failed for document %s", document.id)
            try:
                get_engine().delete_document(document.id, request.user.id)
            except Exception:
                logger.exception("Vector cleanup failed for document %s", document.id)
            document.file.delete(save=False)
            document.delete()
            errors.append(f"{original_name}: The file could not be indexed. Check that it is valid and text-readable.")

    status_code = 200 if indexed else 400
    return JsonResponse({"indexed": indexed, "errors": errors}, status=status_code)


@require_http_methods(["DELETE"])
@api_login_required
def api_delete_document(request, document_id):
    document = get_object_or_404(Document, id=document_id, owner=request.user)
    try:
        get_engine().delete_document(document.id, request.user.id)
    except Exception:
        logger.exception("Vector deletion failed for document %s", document.id)
        return JsonResponse({"error": "The indexed passages could not be removed. Please retry."}, status=503)
    document.file.delete(save=False)
    document.delete()
    return JsonResponse({"message": "Document removed."})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_conversations(request):
    if request.method == "GET":
        rows = Conversation.objects.filter(owner=request.user).values("id", "title", "updated_at")[:60]
        conversations = [{
            "id": str(row["id"]),
            "title": row["title"],
            "updated_at": row["updated_at"].isoformat(),
        } for row in rows]
        return JsonResponse({"conversations": conversations})

    conversation = Conversation.objects.create(owner=request.user)
    return JsonResponse({"id": str(conversation.id), "title": conversation.title}, status=201)


@require_http_methods(["GET", "DELETE", "PATCH"])
@api_login_required
def api_conversation_detail(request, conversation_id):
    conversation = get_object_or_404(Conversation, id=conversation_id, owner=request.user)
    if request.method == "DELETE":
        conversation.delete()
        return JsonResponse({"message": "Conversation deleted."})

    if request.method == "PATCH":
        try:
            payload = read_json(request)
        except ValueError:
            return JsonResponse({"error": "Invalid JSON."}, status=400)
        if isinstance(payload, dict) and "accept_retry" in payload:
            try:
                ticket = payload["accept_retry"]
                if not isinstance(ticket, str):
                    raise ValueError
                data = signing.loads(ticket, salt="folio.retry", max_age=300)
                if data["chat"] != str(conversation.pk) or data["owner"] != request.user.pk:
                    raise Http404
                return JsonResponse(save_turn(conversation, None, data["answer"], data["sources"], data["retry"]))
            except (signing.BadSignature, ValueError):
                return JsonResponse({"error": "This reply expired or the chat changed. Reload and retry."}, status=409)
        title = payload.get("title") if isinstance(payload, dict) else None
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 100:
            return JsonResponse({"error": "Use a title between 1 and 100 characters."}, status=400)
        conversation.title = " ".join(title.split())
        conversation.save(update_fields=["title", "updated_at"])
        return JsonResponse({"title": conversation.title})

    messages_data = list(conversation.messages.values("id", "role", "content", "sources", "created_at"))
    for item in messages_data:
        item["created_at"] = item["created_at"].isoformat()
    return JsonResponse({
        "id": str(conversation.id),
        "title": conversation.title,
        "messages": messages_data,
    })


@require_POST
@api_login_required
def api_chat(request):
    try:
        payload = read_json(request)
        if not isinstance(payload, dict):
            return JsonResponse({"error": "Expected a JSON object."}, status=400)
        selected = payload.get("document_ids")
        if selected is not None:
            try:
                if not isinstance(selected, list) or not selected:
                    raise ValueError
                selected = {str(UUID(str(pk))) for pk in selected}
            except ValueError:
                return JsonResponse({"error": "Choose one or more documents."}, status=400)
            count = Document.objects.filter(owner=request.user, status=Document.Status.READY, pk__in=selected).count()
            if count != len(selected):
                return JsonResponse({"error": "A selected document is unavailable."}, status=404)
        conversation_id = payload.get("conversation_id")
        if conversation_id:
            try:
                pk = UUID(str(conversation_id))
            except ValueError:
                raise Http404
            conversation = get_object_or_404(Conversation, pk=pk, owner=request.user)
        else:
            conversation = Conversation(owner=request.user)

        retry = payload.get("regenerate_id")
        previous_messages = list(
            conversation.messages.order_by("-created_at", "-id").values("id", "role", "content", "sources")[:8]
        ) if conversation_id else []
        if retry is not None:
            if (type(retry) is not int or len(previous_messages) < 2
                    or previous_messages[0]["id"] != retry
                    or previous_messages[0]["role"] != Message.Role.ASSISTANT
                    or previous_messages[1]["role"] != Message.Role.USER):
                return JsonResponse({"error": "Reload the conversation and retry its latest answer."}, status=409)
            question = previous_messages[1]["content"]
            previous_messages = previous_messages[2:]
        else:
            question = payload.get("question")
            if not isinstance(question, str) or not question.strip() or len(question) > 5000:
                return JsonResponse({"error": "Write a question of up to 5,000 characters."}, status=400)
            question = question.strip()
            previous_messages = previous_messages[:6]

        # Stop at the last answer that relied on a source outside the current selection.
        if selected is not None:
            for index, item in enumerate(previous_messages):
                if any(source.get("document_id") not in selected for source in item["sources"]):
                    previous_messages = previous_messages[:index]
                    break
        previous_messages.reverse()


        try:
            top_k = max(1, min(int(payload.get("top_k", 4)), 8))
        except (TypeError, ValueError):
            top_k = 4

        options = dict(user_id=request.user.pk, question=question, top_k=top_k,
                       history=previous_messages, document_ids=selected)
        if payload.get("stream") is True:
            response = StreamingHttpResponse(
                stream_reply(conversation, options, retry), content_type="application/x-ndjson"
            )
            response["Cache-Control"] = "no-store, no-transform"
            response["X-Accel-Buffering"] = "no"
            return response

        result = get_engine().ask(**options)
        return JsonResponse(save_turn(conversation, question, result["answer"], result["sources"], retry))
    except Http404:
        return JsonResponse({"error": "That conversation could not be found."}, status=404)
    except ValueError as error:
        return JsonResponse({"error": str(error)}, status=400)
    except Exception:
        logger.exception("Chat generation failed for user %s", request.user.id)
        return JsonResponse({
            "error": "I couldn't complete that response. The language model may be unavailable; check its connection and try again."
        }, status=503)


@require_GET
@api_login_required
def api_passage(request, document_id, chunk):
    doc = get_object_or_404(Document, pk=document_id, owner=request.user, status=Document.Status.READY)
    if chunk >= doc.chunk_count:
        raise Http404
    try:
        passage = get_engine().passage(request.user.pk, doc.pk, chunk)
    except Exception:
        logger.exception("Passage lookup failed for %s", doc.pk)
        return JsonResponse({"error": "Could not open this passage."}, status=503)
    if not passage:
        raise Http404
    return JsonResponse({"text": passage, "name": doc.original_name})


@transaction.atomic
def save_turn(conversation, question, answer, sources, retry=None):
    # Defer both messages until generation finishes so interrupted replies stay out of history.
    if conversation._state.adding:
        conversation.save(force_insert=True)
    else:
        conversation = Conversation.objects.select_for_update().get(
            pk=conversation.pk, owner_id=conversation.owner_id
        )
    if retry is not None:
        latest = conversation.messages.order_by("-created_at", "-id").first()
        if not latest or latest.pk != retry or latest.role != Message.Role.ASSISTANT:
            raise ValueError("This conversation changed. Reload it and try again.")
        latest.delete()
    else:
        if conversation.title == "New conversation" and not conversation.messages.exists():
            conversation.title = question[:96].strip()
        Message.objects.create(conversation=conversation, role=Message.Role.USER, content=question)
    conversation.save(update_fields=["title", "updated_at"])
    reply = Message.objects.create(conversation=conversation, role=Message.Role.ASSISTANT,
                                   content=answer, sources=sources)
    return {"conversation_id": str(conversation.pk), "title": conversation.title, "message_id": reply.pk,
            "answer": answer, "sources": sources}


def stream_reply(conversation, options, retry):
    def event(**fields):
        return json.dumps(fields) + "\n"

    tokens = None
    try:
        yield event(status="searching")
        result = get_engine().ask(**options, stream=True)
        tokens = result.get("tokens")
        parts = []
        for token in tokens if tokens is not None else [result["answer"]]:
            if token:
                parts.append(token)
                yield event(token=token)
        answer = "".join(parts).strip()
        if not answer:
            raise RuntimeError("Empty model reply")
        if retry is not None:
            # A closed browser stream does not necessarily interrupt the server generator.
            # Only commit after the browser acknowledges receipt of the complete reply.
            ticket = signing.dumps({"owner": conversation.owner_id, "chat": str(conversation.pk),
                                    "retry": retry, "answer": answer, "sources": result["sources"]},
                                   salt="folio.retry")
            yield event(done=True, ticket=ticket)
            return
        saved = save_turn(conversation, options["question"], answer, result["sources"])
        yield event(done=True, **saved)
    except Exception:
        logger.exception("Streaming failed for conversation %s", conversation.pk)
        yield event(error="Could not finish the answer. Check your sources and model connection.")
    finally:
        if hasattr(tokens, "close"):
            tokens.close()
