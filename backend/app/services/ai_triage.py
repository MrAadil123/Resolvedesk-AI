import json
import re
from typing import Dict, List
from sqlalchemy.orm import Session
from app.core.config import settings
from app.models.models import Ticket, TicketCategory, TicketPriority, TicketStatus

CATEGORY_RULES = {
    TicketCategory.NETWORK: (
        ["vpn", "wifi", "wi-fi", "internet", "network", "dns", "proxy", "firewall", "ethernet", "disconnect"],
        "1. Verify network adapter status and reconnect to corporate Wi-Fi/Ethernet. "
        "2. Flush DNS cache (ipconfig /flushdns) and restart the VPN client. "
        "3. Switch to the secondary VPN gateway and re-verify MFA.",
    ),
    TicketCategory.HARDWARE: (
        ["laptop", "battery", "screen", "monitor", "keyboard", "mouse", "overheat", "fan", "charger", "printer", "usb", "hardware"],
        "1. Save work and perform a full hardware power cycle (shut down for 30 seconds). "
        "2. Check device power/display cables and run vendor diagnostics (BIOS/driver updates). "
        "3. If overheating or physical damage persists, book a workstation swap with IT Desk.",
    ),
    TicketCategory.ACCESS: (
        ["access", "permission", "403", "401", "login", "password", "sso", "mfa", "locked", "github", "jira", "vpn access", "role", "account"],
        "1. Confirm corporate SSO/SAML session is active and clear browser cookies. "
        "2. Check if MFA token or password has expired in the IAM self-service portal. "
        "3. Request manager approval for role/repository entitlement provisioning.",
    ),
    TicketCategory.SOFTWARE: (
        ["crash", "error", "install", "update", "outlook", "teams", "excel", "docker", "vscode", "software", "app", "license", "freeze", "slow"],
        "1. Close the application completely and clear its local cache folder. "
        "2. Verify pending OS/software patches in Company Portal and relaunch. "
        "3. Capture the exact error code/screenshot for L2 application support.",
    ),
}

CRITICAL_KEYWORDS = ["production down", "outage", "server down", "security breach", "ransomware", "all users", "cannot boot", "urgent", "critical"]
HIGH_KEYWORDS = ["blocked", "cannot work", "vpn", "crash", "locked out", "403", "failed", "disconnect"]
LOW_KEYWORDS = ["how to", "question", "request", "mouse", "minor", "cosmetic", "feedback"]


def _find_similar_resolved_tickets(db: Session, title: str, description: str, limit: int = 3) -> List[Ticket]:
    words = set(re.findall(r"[a-zA-Z]{4,}", f"{title} {description}".lower()))
    if not words:
        return []
    resolved = (
        db.query(Ticket)
        .filter(Ticket.status.in_([TicketStatus.RESOLVED, TicketStatus.CLOSED]))
        .order_by(Ticket.created_at.desc())
        .limit(30)
        .all()
    )
    scored = []
    for t in resolved:
        t_words = set(re.findall(r"[a-zA-Z]{4,}", f"{t.title} {t.description}".lower()))
        overlap = len(words & t_words)
        if overlap > 0:
            scored.append((overlap, t))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [item[1] for item in scored[:limit]]


def _rule_based_triage(title: str, description: str, similar_tickets: List[Ticket]) -> Dict:
    text = f"{title} {description}".lower()

    best_category = TicketCategory.OTHER
    best_score = 0
    best_fix = (
        "1. Restart the affected service or workstation and reproduce the issue. "
        "2. Collect exact timestamps and screenshots of any error dialogs. "
        "3. Escalate to the assigned IT support agent for targeted diagnostics."
    )

    for cat, (keywords, fix_text) in CATEGORY_RULES.items():
        score = sum(1 for kw in keywords if kw in text)
        if score > best_score:
            best_score = score
            best_category = cat
            best_fix = fix_text

    if any(kw in text for kw in CRITICAL_KEYWORDS):
        priority = TicketPriority.CRITICAL
    elif any(kw in text for kw in HIGH_KEYWORDS):
        priority = TicketPriority.HIGH
    elif any(kw in text for kw in LOW_KEYWORDS):
        priority = TicketPriority.LOW
    else:
        priority = TicketPriority.MEDIUM

    if similar_tickets and similar_tickets[0].ai_suggested_fix:
        ref = similar_tickets[0]
        best_fix = f"{best_fix} (Related past fix from Ticket #{ref.id}: {ref.ai_suggested_fix})"

    confidence = min(0.90, 0.65 + 0.08 * best_score) if best_score > 0 else 0.60
    return {
        "category": best_category,
        "priority": priority,
        "suggested_fix": best_fix,
        "confidence": round(confidence, 2),
        "source": "rule_fallback",
    }


def run_ai_triage(db: Session, title: str, description: str) -> Dict:
    similar = _find_similar_resolved_tickets(db, title, description)

    if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY.strip():
        try:
            from google import genai
            from google.genai import types

            history_ctx = "\n".join(
                f"- Past Ticket #{t.id} [{t.category.value}/{t.priority.value}]: {t.title} -> Fix: {t.ai_suggested_fix}"
                for t in similar
            ) or "No similar past resolved tickets found."

            prompt = (
                "You are an enterprise IT Service Desk AI triage engine. "
                "Classify the incoming ticket and provide a concise 3-step troubleshooting fix.\n\n"
                f"Title: {title}\nDescription: {description}\n\n"
                f"Historical Resolved Tickets:\n{history_ctx}\n\n"
                'Return ONLY strict JSON with keys: '
                '"category" (one of: Network, Hardware, Software, Access, Other), '
                '"priority" (one of: LOW, MEDIUM, HIGH, CRITICAL), '
                '"suggested_fix" (concise numbered 1-2-3 steps), '
                '"confidence" (float between 0.0 and 1.0).'
            )

            client = genai.Client(api_key=settings.GEMINI_API_KEY.strip())
            response = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.2,
                ),
            )
            data = json.loads(response.text)
            cat_map = {c.value.lower(): c for c in TicketCategory}
            pri_map = {p.value.lower(): p for p in TicketPriority}

            return {
                "category": cat_map.get(str(data.get("category", "")).lower(), TicketCategory.OTHER),
                "priority": pri_map.get(str(data.get("priority", "")).lower(), TicketPriority.MEDIUM),
                "suggested_fix": str(data.get("suggested_fix", ""))[:1000] or "Contact IT Support.",
                "confidence": max(0.0, min(1.0, float(data.get("confidence", 0.85)))),
                "source": "gemini_ai",
            }
        except Exception:
            pass

    return _rule_based_triage(title, description, similar)