import hmac

from fastapi import Header, HTTPException

from app import config


def require_service_token(x_service_token: str = Header(default="")) -> None:
    """Only the Express API may call this service. Compared in constant time."""
    if not config.SERVICE_TOKEN or len(config.SERVICE_TOKEN) < 16:
        raise HTTPException(status_code=503, detail="AI service token is not configured")
    if not hmac.compare_digest(x_service_token, config.SERVICE_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid service token")
