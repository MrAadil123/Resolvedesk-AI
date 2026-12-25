# ResolveDesk AI — Enterprise IT Service Desk & Incident Ticketing Platform

A full-stack, role-based IT Service Desk web application built with **FastAPI**, **PostgreSQL (Neon)**, **React + Tailwind CSS**, and **Gemini AI**. Designed around enterprise IT workflows including Role-Based Access Control (RBAC), least-loaded agent routing, SLA breach tracking, ACID-compliant audit trails, and resilient AI auto-triage.

## Live Demo
* **Frontend (Vercel):** `https://resolvedesk-ai-x36h.onrender.com`
* **Backend API Docs (Render Swagger):** `https://resolvedesk-ai-x36h.onrender.com/docs`

### Demo Credentials (1-Click Login Supported on UI)
| Role | Email | Password | Permissions |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@resolvedesk.com` | `Admin@123` | Full queue, SLA analytics, audit trail, user RBAC management |
| **IT Agent** | `agent1@resolvedesk.com` | `Agent@123` | Ticket queue, SLA updates, internal notes, analytics |
| **Employee** | `employee@resolvedesk.com` | `Employee@123` | Create tickets, view AI fixes, track & comment on own tickets |

---

## System Architecture

```mermaid
flowchart LR
    UI["React + Vite + Tailwind UI"] -->|HTTPS + JWT Bearer| API["FastAPI REST Backend"]
    API --> AUTH["RBAC & JWT Security Layer"]
    API --> TRIAGE["AI Auto-Triage Service"]
    TRIAGE -->|Structured JSON| GEMINI["Gemini 2.5 Flash API"]
    TRIAGE -->|Resilient Fallback| RULES["Rule-Based Classifier + Historical Context"]
    API --> ORM["SQLAlchemy ORM (ACID Transactions)"]
    ORM --> DB[("PostgreSQL (Neon Cloud)")]
```

## Database Schema (5 Normalized Tables)

```mermaid
erDiagram
    USERS ||--o{ TICKETS : creates
    USERS ||--o{ TICKETS : assigned_to
    TICKETS ||--o{ TICKET_COMMENTS : has
    TICKETS ||--o{ AUDIT_LOGS : tracks
    USERS ||--o{ TICKET_COMMENTS : writes
    USERS ||--o{ AUDIT_LOGS : performs
    SLA_POLICIES ||--o{ TICKETS : governs_priority
```

---

## Key Engineering Highlights
* **Normalized Relational Schema:** 5 PostgreSQL tables (`users`, `tickets`, `ticket_comments`, `sla_policies`, `audit_logs`) with foreign keys, cascade rules, and query indexes on `status`, `priority`, `assigned_to`, and `sla_due_at`.
* **ACID Transaction Integrity:** Every ticket creation, status transition, priority change, and reassignment writes an immutable entry to `audit_logs` within the same database transaction with automatic rollback on failure.
* **Resilient AI Auto-Triage:** Classifies incoming incidents (`Network`, `Hardware`, `Software`, `Access`, `Other`), predicts severity, references past resolved tickets for context, and gracefully falls back to a deterministic rule engine if the LLM API is unavailable.
* **Role-Based Access Control (RBAC):** JWT authentication + `bcrypt` password hashing enforcing strict separation between Employees, Agents, and Admins (including hiding internal agent notes from employees).
* **Automated Testing & CI/CD:** Isolated `Pytest` integration suite (7 tests covering auth, RBAC, AI triage, SLA, audit logging, and analytics) executed automatically via GitHub Actions on every push.

---

## Tech Stack
* **Backend:** Python 3.12, FastAPI, SQLAlchemy 2.0, Pydantic v2, PyJWT, bcrypt
* **Database:** PostgreSQL (Neon Serverless)
* **AI Layer:** Google Gemini API (`google-genai`) + deterministic rule fallback
* **Frontend:** React 18, Vite, Tailwind CSS, Lucide Icons
* **DevOps:** Docker, Docker Compose, GitHub Actions CI, Render, Vercel

---

## Local Setup

### Option A: Run Manually
```bash
# 1. Backend
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python seed.py
uvicorn app.main:app --reload

# 2. Frontend (new terminal)
cd frontend
npm install
npm run dev
```

### Option B: Run with Docker Compose
```bash
docker compose up --build
```

### Run Automated Tests
```bash
cd backend
pytest -v
```