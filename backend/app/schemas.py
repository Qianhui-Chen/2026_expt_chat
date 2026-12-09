from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class StartSessionRequest(BaseModel):
    entry_code: str = Field(min_length=1, max_length=1)


class StartSessionResponse(BaseModel):
    session_token: int
    attempt_number: int
    stance: str
    reply_speed: str


class ClickEventRequest(BaseModel):
    session_token: int
    page: str
    element: str


class PageEnterRequest(BaseModel):
    session_token: int
    page: str


class PageLeaveRequest(BaseModel):
    session_token: int
    page: str
    entered_at: datetime
    left_at: datetime


class ChatSendRequest(BaseModel):
    session_token: int
    message: str = Field(min_length=1, max_length=4000)


class TimingEvent(BaseModel):
    name: Literal["waiting_started", "first_visible", "generation_finished", "display_finished",
                  "pause_started", "pause_finished", "hidden", "visible", "interrupted", "error"]
    elapsed_ms: float = Field(ge=0, allow_inf_nan=False)


class ReplyTimingRequest(BaseModel):
    session_token: int
    turn_id: str = Field(min_length=1, max_length=36)
    # 保留旧8轮版本延迟上报的兼容性；新会话实际只产生1至5轮。
    round_number: int = Field(ge=1, le=8)
    sequence: int = Field(ge=1)
    status: Literal["waiting", "displaying", "completed", "interrupted", "error"]
    sent_at: datetime
    first_visible_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    generation_finished_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    display_finished_ms: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    planned_delay_ms: int = Field(ge=0)
    char_interval_ms: int = Field(gt=0)
    events: list[TimingEvent] = Field(max_length=200)


class ChatMessageDTO(BaseModel):
    role: str
    content: str
    round_number: int | None = None
    timestamp: datetime


class ChatHistoryResponse(BaseModel):
    messages: list[ChatMessageDTO]
    ai_round_count: int
    chat_finished: bool
    stance: str
    reply_speed: str


class ChatSendResponse(BaseModel):
    user_message: ChatMessageDTO
    ai_message: ChatMessageDTO | None = None
    ai_round_count: int
    chat_finished: bool
    experiment_finished: bool
    completion_code: str | None = None
    stance: str
    reply_speed: str


class SessionResponse(BaseModel):
    attempt_number: int
    stance: str
    reply_speed: str
    ai_round_count: int
    chat_finished: bool
    experiment_finished: bool
    completion_code: str | None = None
