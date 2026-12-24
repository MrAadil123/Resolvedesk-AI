import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import hash_password
from app.main import app
from app.models.models import SLAPolicy, TicketPriority, User, UserRole

TEST_ENGINE = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=TEST_ENGINE)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db
client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_test_db():
    Base.metadata.drop_all(bind=TEST_ENGINE)
    Base.metadata.create_all(bind=TEST_ENGINE)
    db = TestingSessionLocal()
    db.add_all([
        SLAPolicy(priority=TicketPriority.CRITICAL, response_hours=1, resolution_hours=4),
        SLAPolicy(priority=TicketPriority.HIGH, response_hours=2, resolution_hours=8),
        SLAPolicy(priority=TicketPriority.MEDIUM, response_hours=4, resolution_hours=24),
        SLAPolicy(priority=TicketPriority.LOW, response_hours=8, resolution_hours=48),
        User(name="Test Admin", email="admin@test.com", password_hash=hash_password("Pass@123"), role=UserRole.ADMIN, department="IT"),
        User(name="Test Agent", email="agent@test.com", password_hash=hash_password("Pass@123"), role=UserRole.AGENT, department="Network"),
        User(name="Test Emp", email="emp@test.com", password_hash=hash_password("Pass@123"), role=UserRole.EMPLOYEE, department="Eng"),
    ])
    db.commit()
    db.close()


def login_token(email: str, password: str = "Pass@123") -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_register_and_me_flow():
    res = client.post(
        "/api/auth/register",
        json={"name": "New User", "email": "new@test.com", "password": "Password123", "department": "QA"},
    )
    assert res.status_code == 201
    token = res.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role"] == "EMPLOYEE"


def test_ticket_creation_ai_triage_sla_and_assignment():
    headers = login_token("emp@test.com")
    res = client.post(
        "/api/tickets",
        headers=headers,
        json={
            "title": "Corporate VPN keeps disconnecting",
            "description": "My office VPN drops every 5 minutes and I am blocked from working.",
        },
    )
    assert res.status_code == 201
    data = res.json()
    assert data["category"] == "Network"
    assert data["priority"] == "HIGH"
    assert data["assignee_name"] == "Test Agent"
    assert data["sla_due_at"] is not None
    assert len(data["ai_suggested_fix"]) > 10


def test_rbac_blocks_employee_from_admin_analytics():
    emp_headers = login_token("emp@test.com")
    assert client.get("/api/analytics/summary", headers=emp_headers).status_code == 403
    assert client.get("/api/analytics/audit-logs", headers=emp_headers).status_code == 403


def test_agent_status_update_writes_audit_log():
    emp_headers = login_token("emp@test.com")
    agent_headers = login_token("agent@test.com")

    created = client.post(
        "/api/tickets",
        headers=emp_headers,
        json={"title": "Laptop fan loud and overheating", "description": "ThinkPad battery draining fast and overheating."},
    ).json()

    updated = client.patch(
        f"/api/tickets/{created['id']}",
        headers=agent_headers,
        json={"status": "RESOLVED"},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "RESOLVED"
    assert updated.json()["resolved_at"] is not None

    detail = client.get(f"/api/tickets/{created['id']}", headers=agent_headers).json()
    actions = [log["action"] for log in detail["audit_logs"]]
    assert "TICKET_CREATED" in actions
    assert "STATUS_CHANGED" in actions


def test_internal_notes_hidden_from_employees():
    emp_headers = login_token("emp@test.com")
    agent_headers = login_token("agent@test.com")

    ticket_id = client.post(
        "/api/tickets",
        headers=emp_headers,
        json={"title": "Need GitHub repo access", "description": "Getting 403 error pushing to repo."},
    ).json()["id"]

    client.post(
        f"/api/tickets/{ticket_id}/comments",
        headers=agent_headers,
        json={"message": "Internal check: verify IAM group", "is_internal_note": True},
    )
    client.post(
        f"/api/tickets/{ticket_id}/comments",
        headers=agent_headers,
        json={"message": "We are reviewing your access request.", "is_internal_note": False},
    )

    emp_view = client.get(f"/api/tickets/{ticket_id}", headers=emp_headers).json()
    agent_view = client.get(f"/api/tickets/{ticket_id}", headers=agent_headers).json()
    assert len(emp_view["comments"]) == 1
    assert len(agent_view["comments"]) == 2


def test_admin_analytics_summary():
    emp_headers = login_token("emp@test.com")
    admin_headers = login_token("admin@test.com")

    client.post(
        "/api/tickets",
        headers=emp_headers,
        json={"title": "Outlook crashes on startup", "description": "App freezes and throws error on launch."},
    )
    summary = client.get("/api/analytics/summary", headers=admin_headers)
    assert summary.status_code == 200
    assert summary.json()["total_tickets"] == 1