from datetime import datetime, timedelta, timezone
from app.core.database import Base, SessionLocal, engine
from app.core.security import hash_password
from app.models.models import AuditLog, SLAPolicy, Ticket, TicketCategory, TicketPriority, TicketStatus, User, UserRole

def seed_database():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.query(SLAPolicy).count() == 0:
            db.add_all([
                SLAPolicy(priority=TicketPriority.CRITICAL, response_hours=1, resolution_hours=4),
                SLAPolicy(priority=TicketPriority.HIGH, response_hours=2, resolution_hours=8),
                SLAPolicy(priority=TicketPriority.MEDIUM, response_hours=4, resolution_hours=24),
                SLAPolicy(priority=TicketPriority.LOW, response_hours=8, resolution_hours=48),
            ])
            db.commit()

        if db.query(User).count() == 0:
            db.add_all([
                User(name="Aarav Admin", email="admin@resolvedesk.com", password_hash=hash_password("Admin@123"), role=UserRole.ADMIN, department="IT Operations"),
                User(name="Priya Agent", email="agent1@resolvedesk.com", password_hash=hash_password("Agent@123"), role=UserRole.AGENT, department="Network & Security"),
                User(name="Rohan Agent", email="agent2@resolvedesk.com", password_hash=hash_password("Agent@123"), role=UserRole.AGENT, department="Workplace Hardware"),
                User(name="Adil Employee", email="employee@resolvedesk.com", password_hash=hash_password("Employee@123"), role=UserRole.EMPLOYEE, department="Engineering"),
            ])
            db.commit()

        if db.query(Ticket).count() == 0:
            emp = db.query(User).filter(User.email == "employee@resolvedesk.com").first()
            agent1 = db.query(User).filter(User.email == "agent1@resolvedesk.com").first()
            agent2 = db.query(User).filter(User.email == "agent2@resolvedesk.com").first()
            now = datetime.now(timezone.utc)
            sample_tickets = [
                Ticket(title="Corporate VPN disconnects every 10 minutes", description="Cisco AnyConnect drops connection repeatedly while working from home.", category=TicketCategory.NETWORK, priority=TicketPriority.HIGH, status=TicketStatus.RESOLVED, created_by=emp.id, assigned_to=agent1.id, sla_due_at=now - timedelta(hours=20), resolved_at=now - timedelta(hours=22), ai_suggested_fix="1. Clear Cisco AnyConnect DNS cache. 2. Switch VPN gateway to India-West. 3. Re-authenticate MFA token.", ai_confidence=0.92, ai_source="seed"),
                Ticket(title="Laptop battery drains rapidly and overheats", description="ThinkPad fan runs at full speed and battery drops from 100% to 20% in 40 minutes.", category=TicketCategory.HARDWARE, priority=TicketPriority.MEDIUM, status=TicketStatus.RESOLVED, created_by=emp.id, assigned_to=agent2.id, sla_due_at=now - timedelta(hours=10), resolved_at=now - timedelta(hours=15), ai_suggested_fix="1. Run Lenovo Vantage BIOS update. 2. Check Task Manager for runaway background updater. 3. Schedule battery diagnostics at IT desk.", ai_confidence=0.88, ai_source="seed"),
                Ticket(title="Need GitHub Enterprise repository write access", description="Unable to push code to internal-payments-api repository; getting 403 error.", category=TicketCategory.ACCESS, priority=TicketPriority.MEDIUM, status=TicketStatus.OPEN, created_by=emp.id, assigned_to=agent1.id, sla_due_at=now + timedelta(hours=18), ai_suggested_fix="1. Verify SSO SAML authorization on GitHub account. 2. Request team lead approval in IAM portal.", ai_confidence=0.90, ai_source="seed"),
            ]
            db.add_all(sample_tickets)
            db.flush()
            for t in sample_tickets:
                db.add(AuditLog(ticket_id=t.id, actor_id=emp.id, action="TICKET_CREATED", old_value=None, new_value=t.status.value))
            db.commit()
        print("SUCCESS: Neon database seeded!")
    finally:
        db.close()

if __name__ == "__main__":
    seed_database()