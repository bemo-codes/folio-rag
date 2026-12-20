from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse

from .models import Conversation, Message


class WorkspaceAccessTests(TestCase):
    def setUp(self):
        self.alice = User.objects.create_user(username="alice", password="Test-pass-3491")
        self.bob = User.objects.create_user(username="bob", password="Test-pass-3491")

    def test_dashboard_requires_login(self):
        response = self.client.get(reverse("dashboard"))
        self.assertEqual(response.status_code, 302)

    def test_conversation_is_not_visible_to_another_user(self):
        conversation = Conversation.objects.create(owner=self.alice, title="Alice's notes")
        Message.objects.create(conversation=conversation, role="user", content="Private question")
        self.client.login(username="bob", password="Test-pass-3491")
        response = self.client.get(reverse("api_conversation_detail", args=[conversation.id]))
        self.assertEqual(response.status_code, 404)

    def test_conversation_list_is_account_scoped(self):
        Conversation.objects.create(owner=self.alice, title="Alice only")
        Conversation.objects.create(owner=self.bob, title="Bob only")
        self.client.login(username="alice", password="Test-pass-3491")
        response = self.client.get(reverse("api_conversations"))
        self.assertEqual(response.status_code, 200)
        titles = [row["title"] for row in response.json()["conversations"]]
        self.assertEqual(titles, ["Alice only"])

    def test_user_documents_are_account_scoped(self):
        from .models import Document
        Document.objects.create(
            owner=self.alice, original_name="alice.pdf", status="ready",
            file="documents/alice.pdf",
        )
        Document.objects.create(
            owner=self.bob, original_name="bob.pdf", status="ready",
            file="documents/bob.pdf",
        )
        self.client.login(username="alice", password="Test-pass-3491")
        response = self.client.get(reverse("api_documents"))
        self.assertEqual(response.status_code, 200)
        names = [row["name"] for row in response.json()["documents"]]
        self.assertEqual(names, ["alice.pdf"])

    def test_health_endpoint_is_public_for_host_monitoring(self):
        response = self.client.get(reverse("healthz"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
