from django.urls import path
from . import views

urlpatterns = [
    path("api/documents/<uuid:document_id>/passages/<int:chunk>/", views.api_passage, name="api_passage"),
    path("", views.dashboard, name="dashboard"),
    path("accounts/login/", views.login_view, name="login"),
    path("accounts/signup/", views.signup_view, name="signup"),
    path("accounts/logout/", views.logout_view, name="logout"),
    path("healthz/", views.healthz, name="healthz"),
    path("api/health/", views.api_health, name="api_health"),
    path("api/documents/", views.api_documents, name="api_documents"),
    path("api/upload/", views.api_upload, name="api_upload"),
    path("api/documents/<uuid:document_id>/", views.api_delete_document, name="api_delete_document"),
    path("api/conversations/", views.api_conversations, name="api_conversations"),
    path("api/conversations/<uuid:conversation_id>/", views.api_conversation_detail, name="api_conversation_detail"),
    path("api/chat/", views.api_chat, name="api_chat"),
]
