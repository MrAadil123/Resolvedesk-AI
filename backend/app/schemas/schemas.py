from datetime import datetime
from typing import Dict, List, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from app.models.models import TicketCategory, TicketPriority, TicketStatus, UserRole


class UserRegister(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=6, max_length=100)
    department: str = "Engineering"


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserRoleUpdate(BaseModel):
    role: UserRole


class UserOut(BaseModel):
    id: int
    name: str
    email: EmailStr
    role: UserRole
    department: str
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class TicketCreate(BaseModel):
    title: str = Field(min_length=5, max_length=200)
    description: str = Field(min_length=10)
    category: Optional[TicketCategory] = None
    priority: Optional[TicketPriority] = None


class TicketUpdate(BaseModel):
    status: Optional[TicketStatus] = None
    priority: Optional[TicketPriority] = None
    category: Optional[TicketCategory] = None
    assigned_to: Optional[int] = None


class CommentCreate(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    is_internal_note: bool = False


class CommentOut(BaseModel):
    id: int
    ticket_id: int
    author_id: int
    author_name: str
    author_role: UserRole
    message: str
    is_internal_note: bool
    created_at: datetime


class AuditLogOut(BaseModel):
    id: int
    ticket_id: int
    ticket_title: Optional[str] = None
    actor_id: int
    actor_name: str
    action: str
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    timestamp: datetime


class TicketOut(BaseModel):
    id: int
    title: str
    description: str
    category: TicketCategory
    priority: TicketPriority
    status: TicketStatus
    created_by: int
    creator_name: str
    assigned_to: Optional[int] = None
    assignee_name: Optional[str] = None
    sla_due_at: Optional[datetime] = None
    is_sla_breached: bool
    resolved_at: Optional[datetime] = None
    ai_suggested_fix: Optional[str] = None
    ai_confidence: Optional[float] = None
    ai_source: str
    created_at: datetime
    updated_at: datetime


class TicketDetailOut(TicketOut):
    comments: List[CommentOut] = []
    audit_logs: List[AuditLogOut] = []


class AgentWorkloadOut(BaseModel):
    agent_id: int
    agent_name: str
    department: str
    active_tickets: int
    resolved_tickets: int


class AnalyticsSummary(BaseModel):
    total_tickets: int
    open_tickets: int
    in_progress_tickets: int
    resolved_tickets: int
    closed_tickets: int
    sla_breached_count: int
    sla_compliance_rate: float
    avg_resolution_hours: Optional[float] = None
    by_category: Dict[str, int]
    by_priority: Dict[str, int]
    agent_workload: List[AgentWorkloadOut]