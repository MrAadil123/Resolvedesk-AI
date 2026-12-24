from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.database import Base, engine
from app.models import models
from app.routers import analytics, auth, tickets

Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="ResolveDesk AI - Enterprise IT Service Desk",
    version="1.0.0",
    description="Role-based IT ticketing platform with SLA breach tracking, ACID audit logs, and AI auto-triage.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(tickets.router)
app.include_router(analytics.router)


@app.get("/health", tags=["System"])
def health_check():
    return {"status": "ok", "service": "ResolveDesk AI Backend"}