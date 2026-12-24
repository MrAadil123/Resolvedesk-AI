from datetime import datetime, timedelta, timezone
from typing import Optional
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.models.models import (
    AuditLog,
    SLAPolicy,
    Ticket,
    TicketCategory,
    TicketPriority,
    TicketStatus,
    User,
    UserRole,
)
from app.schemas.schemas import AuditLogOut, CommentOut, TicketCreate, TicketDetailOut, TicketOut, TicketUpdate
from app.services.ai_triage import run_ai_triage

DEFAULT_SLA_HOURS = {
    TicketPriority.CRITICAL: 4,
    TicketPriority.HIGH: 8,
    TicketPriority.MEDIUM: 24,
    TicketPriority.LOW: 48,
}


def ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def is_ticket_sla_breached(ticket: Ticket) -> bool:
    due = ensure_utc(ticket.sla_due_at)
    if not due:
        return False
    compare_time = (
        ensure_utc(ticket.resolved_at)
        if ticket.status in (TicketStatus.RESOLVED, TicketStatus.CLOSED) and ticket.resolved_at
        else datetime.now(timezone.utc)
    )
    return compare_time > due


def calculate_sla_due(db: Session, priority: TicketPriority, base_time: Optional[datetime] = None) -> datetime:
    policy = db.query(SLAPolicy).filter(SLAPolicy.priority == priority).first()
    hours = policy.resolution_hours if policy else DEFAULT_SLA_HOURS.get(priority, 24)
    start = ensure_utc(base_time) or datetime.now(timezone.utc)
    return start + timedelta(hours=hours)


def pick_least_loaded_agent(db: Session, category: TicketCategory) -> Optional[User]:
    agents = db.query(User).filter(User.role == UserRole.AGENT).all()
    if not agents:
        return None

    active_counts = dict(
        db.query(Ticket.assigned_to, func.count(Ticket.id))
        .filter(
            Ticket.assigned_to.isnot(None),
            Ticket.status.in_([TicketStatus.OPEN, TicketStatus.IN_PROGRESS]),
        )
        .group_by(Ticket.assigned_to)
        .all()
    )

    def sort_key(agent: User):
        load = active_counts.get(agent.id, 0)
        dept_match = 0 if category.value.lower() in agent.department.lower() else 1
        return (load, dept_match, agent.id)

    agents.sort(key=sort_key)
    return agents[0]


def serialize_ticket(ticket: Ticket) -> TicketOut:
    return TicketOut(
        id=ticket.id,
        title=ticket.title,
        description=ticket.description,
        category=ticket.category,
        priority=ticket.priority,
        status=ticket.status,
        created_by=ticket.created_by,
        creator_name=ticket.creator.name if ticket.creator else "Unknown",
        assigned_to=ticket.assigned_to,
        assignee_name=ticket.assignee.name if ticket.assignee else None,
        sla_due_at=ticket.sla_due_at,
        is_sla_breached=is_ticket_sla_breached(ticket),
        resolved_at=ticket.resolved_at,
        ai_suggested_fix=ticket.ai_suggested_fix,
        ai_confidence=ticket.ai_confidence,
        ai_source=ticket.ai_source or "fallback",
        created_at=ticket.created_at,
        updated_at=ticket.updated_at,
    )


def serialize_ticket_detail(ticket: Ticket, include_internal_notes: bool) -> TicketDetailOut:
    base = serialize_ticket(ticket)
    comments = [
        CommentOut(
            id=c.id,
            ticket_id=c.ticket_id,
            author_id=c.author_id,
            author_name=c.author.name if c.author else "Unknown",
            author_role=c.author.role if c.author else UserRole.EMPLOYEE,
            message=c.message,
            is_internal_note=c.is_internal_note,
            created_at=c.created_at,
        )
        for c in sorted(ticket.comments, key=lambda x: x.created_at)
        if include_internal_notes or not c.is_internal_note
    ]
    logs = [
        AuditLogOut(
            id=log.id,
            ticket_id=log.ticket_id,
            ticket_title=ticket.title,
            actor_id=log.actor_id,
            actor_name=log.actor.name if log.actor else "Unknown",
            action=log.action,
            old_value=log.old_value,
            new_value=log.new_value,
            timestamp=log.timestamp,
        )
        for log in sorted(ticket.audit_logs, key=lambda x: x.timestamp, reverse=True)
    ]
    return TicketDetailOut(**base.model_dump(), comments=comments, audit_logs=logs)


def create_ticket_atomic(db: Session, payload: TicketCreate, current_user: User) -> Ticket:
    triage = run_ai_triage(db, payload.title, payload.description)
    category = payload.category or triage["category"]
    priority = payload.priority or triage["priority"]
    agent = pick_least_loaded_agent(db, category)
    sla_due = calculate_sla_due(db, priority)

    try:
        ticket = Ticket(
            title=payload.title,
            description=payload.description,
            category=category,
            priority=priority,
            status=TicketStatus.OPEN,
            created_by=current_user.id,
            assigned_to=agent.id if agent else None,
            sla_due_at=sla_due,
            ai_suggested_fix=triage["suggested_fix"],
            ai_confidence=triage["confidence"],
            ai_source=triage["source"],
        )
        db.add(ticket)
        db.flush()

        db.add(
            AuditLog(
                ticket_id=ticket.id,
                actor_id=current_user.id,
                action="TICKET_CREATED",
                old_value=None,
                new_value=f"{category.value} | {priority.value} | assigned={agent.name if agent else 'Unassigned'}",
            )
        )
        db.commit()
        db.refresh(ticket)
        return ticket
    except Exception:
        db.rollback()
        raise


def update_ticket_atomic(db: Session, ticket: Ticket, payload: TicketUpdate, actor: User) -> Ticket:
    try:
        if payload.status is not None and payload.status != ticket.status:
            old_status = ticket.status.value
            ticket.status = payload.status
            if payload.status in (TicketStatus.RESOLVED, TicketStatus.CLOSED) and not ticket.resolved_at:
                ticket.resolved_at = datetime.now(timezone.utc)
            elif payload.status in (TicketStatus.OPEN, TicketStatus.IN_PROGRESS):
                ticket.resolved_at = None
            db.add(
                AuditLog(
                    ticket_id=ticket.id,
                    actor_id=actor.id,
                    action="STATUS_CHANGED",
                    old_value=old_status,
                    new_value=payload.status.value,
                )
            )

        if payload.priority is not None and payload.priority != ticket.priority:
            old_priority = ticket.priority.value
            ticket.priority = payload.priority
            ticket.sla_due_at = calculate_sla_due(db, payload.priority, ticket.created_at)
            db.add(
                AuditLog(
                    ticket_id=ticket.id,
                    actor_id=actor.id,
                    action="PRIORITY_CHANGED",
                    old_value=old_priority,
                    new_value=payload.priority.value,
                )
            )

        if payload.category is not None and payload.category != ticket.category:
            old_cat = ticket.category.value
            ticket.category = payload.category
            db.add(
                AuditLog(
                    ticket_id=ticket.id,
                    actor_id=actor.id,
                    action="CATEGORY_CHANGED",
                    old_value=old_cat,
                    new_value=payload.category.value,
                )
            )

        if payload.assigned_to is not None and payload.assigned_to != ticket.assigned_to:
            old_assignee = ticket.assignee.name if ticket.assignee else "Unassigned"
            new_agent = db.query(User).filter(User.id == payload.assigned_to).first()
            if not new_agent:
                raise ValueError("Target assignee user not found")
            ticket.assigned_to = new_agent.id
            db.add(
                AuditLog(
                    ticket_id=ticket.id,
                    actor_id=actor.id,
                    action="TICKET_REASSIGNED",
                    old_value=old_assignee,
                    new_value=new_agent.name,
                )
            )

        db.commit()
        db.refresh(ticket)
        return ticket
    except Exception:
        db.rollback()
        raise