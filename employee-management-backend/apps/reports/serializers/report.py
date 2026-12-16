from rest_framework import serializers
from apps.reports.models import Report


class ReportSerializer(serializers.ModelSerializer):
    generated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Report
        fields = (
            "id",
            "title",
            "report_type",
            "data_payload",
            "generated_by",
            "generated_by_name",
            "created_at",
        )
        read_only_fields = fields

    def get_generated_by_name(self, obj):
        if obj.generated_by:
            full_name = f"{obj.generated_by.first_name} {obj.generated_by.last_name}".strip()
            return full_name or obj.generated_by.email
        return "System"
