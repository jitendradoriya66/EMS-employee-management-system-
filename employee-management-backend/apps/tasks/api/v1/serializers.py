from rest_framework import serializers
from apps.tasks.models.task import Task


class TaskSerializer(serializers.ModelSerializer):
    assigneeName = serializers.SerializerMethodField()
    assigneeDepartment = serializers.SerializerMethodField()
    projectName = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = (
            "id",
            "title",
            "description",
            "status",
            "due_date",
            "assignee",
            "assigneeName",
            "assigneeDepartment",
            "project",
            "projectName",
            "created_at",
        )
        read_only_fields = ("id", "created_at")
        extra_kwargs = {
            "project": {"required": False, "allow_null": True},
            "assignee": {"required": False, "allow_null": True},
        }

    def get_assigneeName(self, obj):
        if obj.assignee and obj.assignee.user:
            return f"{obj.assignee.user.first_name} {obj.assignee.user.last_name}".strip()
        return None

    def get_assigneeDepartment(self, obj):
        if obj.assignee and obj.assignee.department:
            return obj.assignee.department.name
        return None

    def get_projectName(self, obj):
        if obj.project:
            return obj.project.name
        return None
