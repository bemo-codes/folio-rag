from django.contrib import admin
from .models import Conversation, Document, Message


@admin.register(Document)
class DocumentAdmin(admin.ModelAdmin):
    list_display = ("original_name", "owner", "status", "chunk_count", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("original_name", "owner__username")
    readonly_fields = ("id", "created_at", "indexed_at")


class MessageInline(admin.TabularInline):
    model = Message
    extra = 0
    readonly_fields = ("role", "content", "sources", "created_at")
    can_delete = False


@admin.register(Conversation)
class ConversationAdmin(admin.ModelAdmin):
    list_display = ("title", "owner", "updated_at")
    search_fields = ("title", "owner__username")
    inlines = (MessageInline,)
