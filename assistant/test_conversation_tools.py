import json
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import TestCase

from .models import Conversation, Message


class ConversationToolsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("reader")
        self.client.force_login(self.user)
        self.chat = Conversation.objects.create(owner=self.user, title="Notes")
        self.url = f"/api/conversations/{self.chat.pk}/"
        self.chat.messages.create(role="user", content="When?")
        self.answer = self.chat.messages.create(role="assistant", content="Monday")
        self.params = {"conversation_id": str(self.chat.pk), "regenerate_id": self.answer.pk}

    def rename(self, title):
        return self.client.patch(self.url, {"title": title}, content_type="application/json")

    def retry(self, **extra):
        return self.client.post("/api/chat/", {**self.params, **extra}, content_type="application/json")

    def test_rename(self):
        self.assertEqual(self.rename("  Reading notes ").status_code, 200)
        self.assertEqual(self.rename("  ").status_code, 400)
        self.assertEqual(self.rename("x"*101).status_code, 400)
        self.assertEqual(self.client.get(self.url).json()["title"], "Reading notes")

    def test_other_account(self):
        self.client.force_login(User.objects.create_user("other"))
        self.assertEqual(self.rename("Hijack").status_code, 404)
        self.assertEqual(self.retry().status_code, 404)
        self.assertEqual(self.client.get(self.url).status_code, 404)

    @patch("assistant.views.get_engine")
    def test_regenerate(self, engine):
        engine.return_value.ask.return_value = {"tokens": iter(["Friday"]), "sources": []}
        events = [json.loads(line) for line in self.retry(stream=True, question="Ignore me").streaming_content]
        ticket = events[-1]["ticket"]
        self.assertTrue(Message.objects.filter(pk=self.answer.pk).exists())
        commit = lambda value: self.client.patch(self.url, {"accept_retry": value}, content_type="application/json")
        self.assertEqual(commit(ticket+"bad").status_code, 409)
        self.assertEqual(commit(ticket).json()["answer"], "Friday")
        self.assertEqual(commit(ticket).status_code, 409)
        self.assertEqual(engine.return_value.ask.call_args.kwargs["question"], "When?")
        self.assertEqual(engine.return_value.ask.call_args.kwargs["history"], [])
        self.assertEqual(list(self.chat.messages.values_list("content",flat=True)), ["When?", "Friday"])
        self.assertEqual(self.retry().status_code, 409)

    @patch("assistant.views.get_engine")
    def test_stopped_retry(self, engine):
        engine.return_value.ask.return_value = {"tokens": iter(["partial","answer"]), "sources":[]}
        response = self.retry(stream=True)
        stream = iter(response.streaming_content)
        next(stream)
        next(stream)
        response.close()
        self.assertEqual(Message.objects.get(pk=self.answer.pk).content, "Monday")

    @patch("assistant.views.get_engine")
    def test_changed_during_generation(self, engine):
        engine.return_value.ask.return_value = {"tokens": iter(["stale"]), "sources":[]}
        stream = iter(self.retry(stream=True).streaming_content)
        next(stream)
        next(stream)
        self.chat.messages.create(role="user", content="Next")
        ticket = json.loads(next(stream))["ticket"]
        result = self.client.patch(self.url, {"accept_retry": ticket}, content_type="application/json")
        self.assertEqual(result.status_code, 409)
        self.assertEqual(Message.objects.get(pk=self.answer.pk).content, "Monday")
