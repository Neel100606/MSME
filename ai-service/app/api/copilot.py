from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.copilot import answer as answer_mod
from app.copilot import intents
from app.security import require_service_token

router = APIRouter(dependencies=[Depends(require_service_token)])


class IntentRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)


class AnswerRequest(BaseModel):
    business_id: int = Field(gt=0)
    question: str = Field(min_length=1, max_length=500)
    intent: str
    params: dict = {}
    forecast: Optional[dict] = None
    risk: Optional[dict] = None


@router.post("/copilot/intent")
def post_intent(req: IntentRequest):
    return intents.classify(req.question)


@router.post("/copilot/answer")
def post_answer(req: AnswerRequest):
    return answer_mod.answer(req.business_id, req.question, req.intent, req.params, req.forecast, req.risk)
