from fastapi import APIRouter, Depends

from app import config
from app.models import anomaly, delay, forecast
from app.schemas import AnomalyRequest, AnomalyResponse, ForecastRequest, ForecastResponse, RiskRequest
from app.security import require_service_token
from app.api.copilot import router as copilot_router

router = APIRouter(dependencies=[Depends(require_service_token)])
router.include_router(copilot_router)


@router.post("/forecast", response_model=ForecastResponse)
def post_forecast(req: ForecastRequest) -> ForecastResponse:
    return forecast.forecast(req, safe_threshold=config.SAFE_BALANCE)


@router.post("/delay-risk")
def post_delay_risk(req: RiskRequest):
    return {"items": [r.model_dump() for r in delay.score_all(req.customers)]}


@router.post("/anomalies", response_model=AnomalyResponse)
def post_anomalies(req: AnomalyRequest) -> AnomalyResponse:
    return anomaly.detect(req)
