import json
from unittest.mock import Mock, patch

from django.contrib.auth.models import User
from django.test import TestCase

from .models import Document, Message
from .services.evidence import NO_EVIDENCE
from .services.rag_engine import RAGEngine


class EvidenceTests(TestCase):
    question = "What is the author's favourite food? Answer only if explicitly mentioned in the document."

    def setUp(self):
        self.user = User.objects.create_user("reader")
        self.client.force_login(self.user)
        self.doc = Document.objects.create(owner=self.user, file="sample.pdf", original_name="sample.pdf",
                                           chunk_count=2, status="ready")
        self.engine = RAGEngine.__new__(RAGEngine)
        self.engine.generate = Mock(return_value='No mention. However, "I love invented dishes." [S1]')
        self.engine.search_passages = Mock()

    def ask(self, *texts, stream=False):
        self.engine.search_passages.return_value = [
            (text, {"doc_id": str(self.doc.pk), "user_id": str(self.user.pk),
                    "source": "sample.pdf", "chunk_index": i}, 0.2)
            for i, text in enumerate(texts)
        ]
        with patch("assistant.views.get_engine", return_value=self.engine):
            response = self.client.post("/api/chat/", {"question": self.question, "stream": stream},
                                        content_type="application/json")
            if stream:
                events = [json.loads(line) for line in response.streaming_content]
                self.assertNotIn("invented", str(events))
                return events[-1]
            return response.json()

    def test_missing_topic_skips_model(self):
        reply = self.ask("Computer Engineering student.", "Built a local PDF assistant.", stream=True)
        self.engine.generate.assert_not_called()
        self.assertEqual(reply["answer"], NO_EVIDENCE)
        self.assertEqual(reply["sources"], [])
        self.assertEqual(Message.objects.get(role="assistant").content, NO_EVIDENCE)

    def test_related_topic_rejects_fabricated_quote(self):
        reply = self.ask("Built a food delivery app.", stream=True)
        self.engine.generate.assert_called_once()
        self.assertEqual(reply["answer"], NO_EVIDENCE)
        self.assertEqual(reply["sources"], [])

    def test_without_a_tag_a_fabricated_quote_still_fails(self):
        self.engine.generate.return_value = "My favourite food is pizza."
        self.assertEqual(self.ask("The food survey was anonymous.")["answer"], NO_EVIDENCE)

    def test_actual_line_uses_only_its_own_passage(self):
        self.engine.generate.return_value = "My favorite food is rice."
        reply = self.ask("Food survey", "My favorite food\nis rice.")
        self.assertEqual(reply["answer"], "“My favorite food is rice.” [S2]")
        self.assertEqual([s["chunk"] for s in reply["sources"]], [1])

    def test_clipped_denial_fails(self):
        self.engine.generate.return_value = "my favourite food is rice."
        self.assertEqual(self.ask("It is false that my favourite food is rice.")["answer"], NO_EVIDENCE)
