from django.urls import path
from .views import ReportExportAPIView, ReportListAPIView

app_name = "reports"

urlpatterns = [
    path("", ReportListAPIView.as_view(), name="report-list"),
    path("export/", ReportExportAPIView.as_view(), name="report-export"),
]
