import datetime
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.attendance.models.attendance import Attendance
from apps.departments.models.department import Department
from apps.employees.models.employee import Employee
from apps.leave.models.leave_request import LeaveRequest
from apps.reports.models import Report
from apps.tasks.models.task import Task

User = get_user_model()


class TasksDashboardReportsTests(APITestCase):
    def setUp(self):
        self.dept_eng = Department.objects.create(name="Engineering", description="Tech")
        self.dept_hr = Department.objects.create(name="Human Resources", description="People")

        self.admin_user = User.objects.create_user(
            email="admin@ems.local",
            password="Password123!",
            employee_id="EMP000001",
            first_name="Admin",
            last_name="User",
            is_staff=True,
            is_superuser=True,
        )
        self.emp_user = User.objects.create_user(
            email="dev@ems.local",
            password="Password123!",
            employee_id="EMP000002",
            first_name="Dev",
            last_name="One",
            is_staff=False,
        )
        self.other_user = User.objects.create_user(
            email="hr@ems.local",
            password="Password123!",
            employee_id="EMP000003",
            first_name="HR",
            last_name="Two",
            is_staff=False,
        )

        self.emp_profile, _ = Employee.objects.update_or_create(
            user=self.emp_user,
            defaults={
                "department": self.dept_eng,
                "position": "Engineer",
                "start_date": datetime.date.today() - datetime.timedelta(days=100),
                "status": "active",
                "salary": 75000,
                "performance_score": 88,
            },
        )
        self.other_profile, _ = Employee.objects.update_or_create(
            user=self.other_user,
            defaults={
                "department": self.dept_hr,
                "position": "Specialist",
                "start_date": datetime.date.today() - datetime.timedelta(days=40),
                "status": "on-leave",
                "salary": 60000,
                "performance_score": 91,
            },
        )

        Attendance.objects.create(
            employee=self.emp_profile,
            date=datetime.date.today(),
            hours_worked=8.0,
            status="present",
        )
        LeaveRequest.objects.create(
            employee=self.other_profile,
            start_date=datetime.date.today(),
            end_date=datetime.date.today(),
            reason="Personal",
            status="approved",
        )

    def test_admin_can_create_task_without_project_and_employee_updates_status_only(self):
        self.client.force_authenticate(user=self.admin_user)
        create_res = self.client.post(
            "/api/v1/tasks/",
            {
                "title": "Build API endpoint",
                "description": "Implement report export",
                "assignee": str(self.emp_profile.id),
                "due_date": (datetime.date.today() + datetime.timedelta(days=3)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        task_id = create_res.data["id"]
        self.assertIsNone(create_res.data["project"])
        self.assertEqual(create_res.data["assigneeDepartment"], "Engineering")

        # Employee can view their task and update status, but cannot change title or create tasks
        self.client.force_authenticate(user=self.emp_user)
        list_res = self.client.get("/api/v1/tasks/")
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_res.data["results"]), 1)

        patch_ok = self.client.patch(
            f"/api/v1/tasks/{task_id}/",
            {"status": "in_progress"},
            format="json",
        )
        self.assertEqual(patch_ok.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_ok.data["status"], "in_progress")

        patch_denied = self.client.patch(
            f"/api/v1/tasks/{task_id}/",
            {"title": "Hacked title"},
            format="json",
        )
        self.assertEqual(patch_denied.status_code, status.HTTP_403_FORBIDDEN)

        create_denied = self.client.post(
            "/api/v1/tasks/",
            {"title": "Unauthorized"},
            format="json",
        )
        self.assertEqual(create_denied.status_code, status.HTTP_403_FORBIDDEN)

    def test_dashboard_metrics_include_live_departments_and_task_summary(self):
        Task.objects.create(
            title="Overdue task",
            assignee=self.emp_profile,
            status="todo",
            due_date=datetime.date.today() - datetime.timedelta(days=2),
        )
        self.client.force_authenticate(user=self.admin_user)
        res = self.client.get("/api/v1/dashboard/?range=all")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn("Engineering", res.data["departments"])
        self.assertIn("Human Resources", res.data["departments"])
        self.assertEqual(res.data["status_breakdown"]["on_leave"], 1)
        self.assertEqual(res.data["task_summary"]["overdue"], 1)
        self.assertEqual(res.data["attendance_summary"]["present"], 1)

        eng_res = self.client.get("/api/v1/dashboard/?range=all&department_name=Engineering")
        self.assertEqual(eng_res.status_code, status.HTTP_200_OK)
        self.assertEqual(eng_res.data["total_employees"], 1)
        self.assertEqual(eng_res.data["task_summary"]["overdue"], 1)

    def test_reports_export_pdf_xlsx_csv_and_history_logging(self):
        Task.objects.create(title="Audit task", assignee=self.emp_profile, status="done")

        # Regular employee is denied
        self.client.force_authenticate(user=self.emp_user)
        denied = self.client.get("/api/v1/reports/export/?report_type=attendance&export_format=pdf")
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.admin_user)
        for report_type in ("attendance", "leave", "workforce", "tasks"):
            pdf_res = self.client.get(
                f"/api/v1/reports/export/?report_type={report_type}&export_format=pdf"
            )
            self.assertEqual(pdf_res.status_code, status.HTTP_200_OK)
            self.assertTrue(pdf_res.content.startswith(b"%PDF-"))

        xlsx_res = self.client.get(
            "/api/v1/reports/export/?report_type=workforce&export_format=xlsx&department=Engineering"
        )
        self.assertEqual(xlsx_res.status_code, status.HTTP_200_OK)
        self.assertTrue(xlsx_res.content.startswith(b"PK"))

        csv_res = self.client.get("/api/v1/reports/export/?report_type=attendance&export_format=csv")
        self.assertEqual(csv_res.status_code, status.HTTP_200_OK)
        self.assertIn(b"Employee,Department,Date", csv_res.content)

        history_res = self.client.get("/api/v1/reports/")
        self.assertEqual(history_res.status_code, status.HTTP_200_OK)
        self.assertEqual(Report.objects.count(), 6)
        self.assertIn("generated_by_name", history_res.data["results"][0])
