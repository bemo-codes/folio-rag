import json
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import TestCase, override_settings

from .models import Conversation, Message
from .services.rag_engine import RAGEngine


class StreamTests(TestCase):
    def setUp(self):
        self.client.force_login(User.objects.create_user("streamer"))

    def reply(self):
        response = self.client.post("/api/chat/", {"question": "When?", "stream": True},
                                    content_type="application/json")
        self.assertTrue(response.streaming)
        return response

    @patch("assistant.views.get_engine")
    def test_completed(self, get_engine):
        get_engine.return_value.ask.return_value = {"tokens": iter(["Tue", "sday 🌱"]), "sources": []}
        events = [json.loads(line) for line in self.reply().streaming_content]
        self.assertEqual(events[1]["token"], "Tue")
        self.assertEqual(events[-1]["answer"], "Tuesday 🌱")
        self.assertEqual(list(Message.objects.values_list("content", flat=True)), ["When?", "Tuesday 🌱"])

    @patch("assistant.views.get_engine")
    def test_disconnect(self, get_engine):
        closed = []

        def chunks():
            try:
                yield "partial"
                yield "unused"
            finally:
                closed.append(True)

        get_engine.return_value.ask.return_value = {"tokens": chunks(), "sources": []}
        response = self.reply()
        events = iter(response.streaming_content)
        next(events)
        self.assertEqual(json.loads(next(events))["token"], "partial")
        response.close()
        self.assertEqual(closed, [True])
        self.assertFalse(Conversation.objects.exists())

    @patch("assistant.views.get_engine")
    def test_provider_failure(self, get_engine):
        get_engine.return_value.ask.side_effect = RuntimeError("private")
        with self.assertLogs("assistant.views", level="ERROR"):
            events = [json.loads(line) for line in self.reply().streaming_content]
        self.assertNotIn("private", events[-1]["error"])
        self.assertFalse(Message.objects.exists())

    @override_settings(LLM_PROVIDER="ollama")
    def test_ollama_iterator(self):
        engine = RAGEngine.__new__(RAGEngine)
        with patch.object(engine, "ollama", create=True) as provider:
            provider.chat.return_value = (SimpleNamespace(message=SimpleNamespace(content=text), done=done)
                                          for text, done in [("sample", False), ("", True)])
            self.assertEqual(list(engine.generate_tokens([])), ["sample"])
            self.assertTrue(provider.chat.call_args.kwargs["stream"])

    def test_preserves_lines(self):
        self.assertEqual(RAGEngine.chunk_text("A  B\nC | D"), ["A B\nC | D"])
