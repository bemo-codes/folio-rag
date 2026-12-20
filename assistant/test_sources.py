from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from django.contrib.auth.models import User
from django.test import TestCase

from .models import Document
from .services.rag_engine import RAGEngine


class SourceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("reader")
        self.client.force_login(self.user)
        self.other = User.objects.create_user("other")
        self.first, self.second, self.private = [
            Document.objects.create(owner=owner, status="ready", original_name=name,
                                    file=name, chunk_count=1)
            for owner, name in [(self.user, "one.txt"), (self.user, "two.txt"), (self.other, "other.txt")]
        ]

    def test_reject_foreign_or_empty_selection(self):
        for selection, status in [([str(self.private.id)], 404), ([], 400), (["bad"], 400)]:
            response = self.client.post("/api/chat/", {"question": "test", "document_ids": selection},
                                        content_type="application/json")
            self.assertEqual(response.status_code, status)

    def test_passage_access(self):
        url = f"/api/documents/{self.first.id}/passages/0/"
        with patch("assistant.views.get_engine") as engine:
            self.client.force_login(self.other)
            self.assertEqual(self.client.get(url).status_code, 404)
            self.client.force_login(self.user)
            self.assertEqual(self.client.get(url.replace("/0/", "/1/")).status_code, 404)
            self.first.delete()
            self.assertEqual(self.client.get(url).status_code, 404)
            engine.assert_not_called()

    def test_filtered_chat_and_passage(self):
        with TemporaryDirectory(ignore_cleanup_errors=True) as path, self.settings(CHROMA_PATH=path):
            engine = RAGEngine()
            for doc in (self.first, self.second, self.private):
                engine.collection.add(ids=[f"{doc.pk}_0"], documents=[doc.original_name],
                                      embeddings=[[1., 0.]], metadatas=[{
                                          "doc_id": str(doc.pk), "user_id": str(doc.owner_id),
                                          "source": doc.original_name, "chunk_index": 0,
                                      }])
            engine.embedding_model = Mock()
            engine.embedding_model.encode.return_value.tolist.return_value = [1., 0.]
            engine.generate = Mock(return_value="One [S1]")
            with patch("assistant.views.get_engine", return_value=engine):
                result = self.client.post("/api/chat/", {
                    "question": "Which?", "document_ids": [str(self.first.pk)]
                }, content_type="application/json").json()
                self.assertEqual([item["document_id"] for item in result["sources"]], [str(self.first.pk)])
                prompt = engine.generate.call_args.args[0][-1]["content"]
                self.assertNotIn("two.txt", prompt)
                self.assertNotIn("other.txt", prompt)
                url = f"/api/documents/{self.first.id}/passages/0/"
                self.assertEqual(self.client.get(url).json()["text"], "one.txt")
                self.assertIsNone(engine.passage(self.other.pk, self.first.pk, 0))
