from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import IsAuthenticated

from apps.tasks.models.task import Task
from .serializers import TaskSerializer


def _is_manager_or_admin(user):
    return bool(user.is_superuser or user.is_staff)


class TaskViewSet(viewsets.ModelViewSet):
    queryset = Task.objects.select_related(
        "assignee__user",
        "assignee__department",
        "project",
    ).all()
    serializer_class = TaskSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["status", "assignee", "project"]
    search_fields = [
        "title",
        "description",
        "assignee__user__first_name",
        "assignee__user__last_name",
        "project__name",
    ]
    ordering_fields = ["created_at", "due_date", "status", "title"]
    ordering = ["-created_at"]

    def get_queryset(self):
        user = self.request.user
        base_qs = Task.objects.select_related(
            "assignee__user",
            "assignee__department",
            "project",
        )
        if _is_manager_or_admin(user):
            return base_qs.all()

        if hasattr(user, "employee_profile"):
            return base_qs.filter(assignee=user.employee_profile)
        return Task.objects.none()

    def perform_create(self, serializer):
        if not _is_manager_or_admin(self.request.user):
            raise PermissionDenied("Only admins or managers can assign tasks.")
        serializer.save()

    def perform_destroy(self, instance):
        if not _is_manager_or_admin(self.request.user):
            raise PermissionDenied("Only admins or managers can delete tasks.")
        instance.delete()

    def update(self, request, *args, **kwargs):
        if not _is_manager_or_admin(request.user):
            disallowed = set(request.data.keys()) - {"status"}
            if disallowed:
                raise PermissionDenied("Employees can only update task status.")
        return super().update(request, *args, **kwargs)
