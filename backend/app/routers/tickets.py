from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload
from app.core.database import get_db
from app.core.deps import get_current_user, require_roles
from app.models.models import (
    AuditLog,
    Ticket,
    TicketCategory,
    TicketComment,
    TicketPriority,
    TicketStatus,
    User,
    UserRole,
)
from app.schemas.schemas import CommentCreate, CommentOut, TicketCreate, TicketDetailOut, TicketOut, TicketUpdate
from app.services.ticket_service import (
    create_ticket_atomic,
    is_ticket_sla_breached,
    serialize_ticket,
    serialize_ticket_detail,
    update_ticket_atomic,
)

router = APIRouter(prefix="/api/tickets", tags=["Tickets & SLA"])


@router.post("", response_model=TicketOut, status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: TicketCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticket = create_ticket_atomic(db, payload, current_user)
    return serialize_ticket(ticket)


@router.get("", response_model=List[TicketOut])
def list_tickets(
    status_filter: Optional[TicketStatus] = Query(None, alias="status"),
    priority: Optional[TicketPriority] = None,
    category: Optional[TicketCategory] = None,
    sla_breached: Optional[bool] = None,
    search: Optional[str] = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(Ticket).options(joinedload(Ticket.creator), joinedload(Ticket.assignee))

    if current_user.role == UserRole.EMPLOYEE:
        query = query.filter(Ticket.created_by == current_user.id)

    if status_filter:
        query = query.filter(Ticket.status == status_filter)
    if priority:
        query = query.filter(Ticket.priority == priority)
    if category:
        query = query.filter(Ticket.category == category)
    if search:
        pattern = f"%{search.strip()}%"
        query = query.filter(or_(Ticket.title.ilike(pattern), Ticket.description.ilike(pattern)))

    tickets = query.order_by(Ticket.created_at.desc()).offset(offset).limit(limit).all()
    if sla_breached is not None:
        tickets = [t for t in tickets if is_ticket_sla_breached(t) == sla_breached]

    return [serialize_ticket(t) for t in tickets]


@router.get("/{ticket_id}", response_model=TicketDetailOut)
def get_ticket(
    ticket_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticket = (
        db.query(Ticket)
        .options(
            joinedload(Ticket.creator),
            joinedload(Ticket.assignee),
            joinedload(Ticket.comments).joinedload(TicketComment.author),
            joinedload(Ticket.audit_logs).joinedload(AuditLog.actor),
        )
        .filter(Ticket.id == ticket_id)
        .first()
    )
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")

    if current_user.role == UserRole.EMPLOYEE and ticket.created_by != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only view your own tickets")

    include_internal = current_user.role in (UserRole.AGENT, UserRole.ADMIN)
    return serialize_ticket_detail(ticket, include_internal_notes=include_internal)


@router.patch("/{ticket_id}", response_model=TicketOut)
def update_ticket(
    ticket_id: int,
    payload: TicketUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.AGENT, UserRole.ADMIN)),
):
    ticket = db.query(Ticket).filter(Ticket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    try:
        updated = update_ticket_atomic(db, ticket, payload, current_user)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return serialize_ticket(updated)


@router.post("/{ticket_id}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
def add_comment(
    ticket_id: int,
    payload: CommentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticket = db.query(Ticket).filter(Ticket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")

    if current_user.role == UserRole.EMPLOYEE and ticket.created_by != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only comment on your own tickets")

    is_internal = payload.is_internal_note if current_user.role in (UserRole.AGENT, UserRole.ADMIN) else False

    comment = TicketComment(
        ticket_id=ticket.id,
        author_id=current_user.id,
        message=payload.message.strip(),
        is_internal_note=is_internal,
    )
    db.add(comment)
    db.add(
        AuditLog(
            ticket_id=ticket.id,
            actor_id=current_user.id,
            action="INTERNAL_NOTE_ADDED" if is_internal else "COMMENT_ADDED",
            old_value=None,
            new_value=payload.message.strip()[:120],
        )
    )
    db.commit()
    db.refresh(comment)

    return CommentOut(
        id=comment.id,
        ticket_id=comment.ticket_id,
        author_id=comment.author_id,
        author_name=current_user.name,
        author_role=current_user.role,
        message=comment.message,
        is_internal_note=comment.is_internal_note,
        created_at=comment.created_at,
    )