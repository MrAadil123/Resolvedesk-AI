from typing import List
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload
from app.core.database import get_db
from app.core.deps import require_roles
from app.models.models import AuditLog, Ticket, TicketStatus, User, UserRole
from app.schemas.schemas import AgentWorkloadOut, AnalyticsSummary, AuditLogOut
from app.services.ticket_service import ensure_utc, is_ticket_sla_breached

router = APIRouter(prefix="/api/analytics", tags=["Analytics & Audit Logs"])


@router.get("/summary", response_model=AnalyticsSummary)
def get_analytics_summary(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.AGENT, UserRole.ADMIN)),
):
    tickets = db.query(Ticket).all()
    total = len(tickets)

    open_count = sum(1 for t in tickets if t.status == TicketStatus.OPEN)
    in_progress_count = sum(1 for t in tickets if t.status == TicketStatus.IN_PROGRESS)
    resolved_count = sum(1 for t in tickets if t.status == TicketStatus.RESOLVED)
    closed_count = sum(1 for t in tickets if t.status == TicketStatus.CLOSED)
    breached = sum(1 for t in tickets if is_ticket_sla_breached(t))
    compliance = round(((total - breached) / total) * 100, 1) if total > 0 else 100.0

    resolution_durations = []
    for t in tickets:
        if t.resolved_at and t.created_at:
            diff = (ensure_utc(t.resolved_at) - ensure_utc(t.created_at)).total_seconds() / 3600.0
            if diff >= 0:
                resolution_durations.append(diff)
    avg_res_hours = round(sum(resolution_durations) / len(resolution_durations), 2) if resolution_durations else None

    by_category = {}
    by_priority = {}
    for t in tickets:
        by_category[t.category.value] = by_category.get(t.category.value, 0) + 1
        by_priority[t.priority.value] = by_priority.get(t.priority.value, 0) + 1

    agents = db.query(User).filter(User.role == UserRole.AGENT).all()
    workload = [
        AgentWorkloadOut(
            agent_id=a.id,
            agent_name=a.name,
            department=a.department,
            active_tickets=sum(
                1 for t in tickets if t.assigned_to == a.id and t.status in (TicketStatus.OPEN, TicketStatus.IN_PROGRESS)
            ),
            resolved_tickets=sum(
                1 for t in tickets if t.assigned_to == a.id and t.status in (TicketStatus.RESOLVED, TicketStatus.CLOSED)
            ),
        )
        for a in agents
    ]

    return AnalyticsSummary(
        total_tickets=total,
        open_tickets=open_count,
        in_progress_tickets=in_progress_count,
        resolved_tickets=resolved_count,
        closed_tickets=closed_count,
        sla_breached_count=breached,
        sla_compliance_rate=compliance,
        avg_resolution_hours=avg_res_hours,
        by_category=by_category,
        by_priority=by_priority,
        agent_workload=workload,
    )


@router.get("/audit-logs", response_model=List[AuditLogOut])
def get_recent_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN)),
):
    logs = (
        db.query(AuditLog)
        .options(joinedload(AuditLog.actor), joinedload(AuditLog.ticket))
        .order_by(AuditLog.timestamp.desc())
        .limit(limit)
        .all()
    )
    return [
        AuditLogOut(
            id=log.id,
            ticket_id=log.ticket_id,
            ticket_title=log.ticket.title if log.ticket else None,
            actor_id=log.actor_id,
            actor_name=log.actor.name if log.actor else "Unknown",
            action=log.action,
            old_value=log.old_value,
            new_value=log.new_value,
            timestamp=log.timestamp,
        )
        for log in logs
    ]