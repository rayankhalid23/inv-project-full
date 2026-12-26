from datetime import datetime
from typing import Dict, List, Optional
from pydantic import BaseModel, ConfigDict


class FeedbackItemOut(BaseModel):
    id: int
    user_id: int
    user_name: str
    user_role: Optional[str] = None
    store_name: str
    rating: int
    rating_label: Optional[str] = None
    feedback_type: str
    comment: Optional[str] = None
    audio_url: Optional[str] = None
    audio_duration_sec: Optional[int] = None
    allow_marketing: bool
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class FeedbackMyStatusOut(BaseModel):
    has_submitted: bool
    store_name: str
    latest_feedback: Optional[FeedbackItemOut] = None


class FeedbackStatsOut(BaseModel):
    total_count: int
    avg_rating: float
    marketing_approved_count: int
    audio_count: int
    text_count: int
    rating_breakdown: Dict[str, int]


class FeedbackAdminListOut(BaseModel):
    stats: FeedbackStatsOut
    items: List[FeedbackItemOut]
