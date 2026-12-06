from datetime import datetime
import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.conditions import MAX_AI_ROUNDS
from app.database import get_db
from app.models import ClickEvent, PageEvent, ReplyTiming
from app.schemas import (
    ChatHistoryResponse,
    ChatMessageDTO,
    ChatSendRequest,
    ChatSendResponse,
    ClickEventRequest,
    PageEnterRequest,
    PageLeaveRequest,
    ReplyTimingRequest,
    SessionResponse,
    StartSessionRequest,
    StartSessionResponse,
)
from app.services import (
    get_session_by_token,
    list_chat_messages,
    resolve_completion_code,
    send_user_message,
    session_condition,
    start_session_from_entry_code,
    stream_chat_events,
)

router = APIRouter(prefix="/api")


@router.post("/events/reply-timing")
def log_reply_timing(payload: ReplyTimingRequest, db: Session = Depends(get_db)):
    try:
        get_session_by_token(db, payload.session_token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if (payload.first_visible_ms is not None and payload.display_finished_ms is not None
            and payload.display_finished_ms < payload.first_visible_ms):
        raise HTTPException(status_code=422, detail="显示完成时间不能早于首字时间")
    values = payload.model_dump(exclude={"session_token", "events"})
    values["session_id"] = payload.session_token
    values["wait_ms"] = payload.first_visible_ms
    values["total_ms"] = payload.display_finished_ms
    values["display_ms"] = (
        payload.display_finished_ms - payload.first_visible_ms
        if payload.display_finished_ms is not None and payload.first_visible_ms is not None else None
    )
    values["events_json"] = json.dumps([event.model_dump() for event in payload.events], ensure_ascii=False)
    # 原子写入：多个埋点请求乱序到达时，旧快照不能覆盖完成记录。
    if db.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    statement = insert(ReplyTiming).values(**values)
    statement = statement.on_conflict_do_update(
        index_elements=["session_id", "turn_id"],
        set_={key: getattr(statement.excluded, key) for key in values if key not in {"session_id", "turn_id"}},
        where=ReplyTiming.sequence < statement.excluded.sequence,
    )
    db.execute(statement)
    db.commit()
    return {"ok": True}


@router.get("/config")
def get_config():
    return {
        "max_ai_rounds": MAX_AI_ROUNDS,
    }


@router.post("/session/start", response_model=StartSessionResponse)
def start_session(payload: StartSessionRequest, db: Session = Depends(get_db)):
    try:
        session, condition = start_session_from_entry_code(db, payload.entry_code)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return StartSessionResponse(
        session_token=session.id,
        attempt_number=session.attempt_number,
        stance=condition.stance,
        reply_speed=condition.reply_speed,
    )


@router.get("/session/{session_token}", response_model=SessionResponse)
def get_session(session_token: int, db: Session = Depends(get_db)):
    try:
        session = get_session_by_token(db, session_token)
        condition = session_condition(session)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return SessionResponse(
        attempt_number=session.attempt_number,
        stance=condition.stance,
        reply_speed=condition.reply_speed,
        ai_round_count=session.ai_round_count,
        chat_finished=bool(session.chat_finished),
        experiment_finished=bool(session.experiment_finished),
        completion_code=(resolve_completion_code(db, session) if session.experiment_finished else None),
    )


@router.post("/events/click")
def log_click(payload: ClickEventRequest, db: Session = Depends(get_db)):
    try:
        session = get_session_by_token(db, payload.session_token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    db.add(
        ClickEvent(
            session_id=session.id,
            page=payload.page,
            element=payload.element,
        )
    )
    db.commit()
    return {"ok": True}


@router.post("/events/page-enter")
def log_page_enter(payload: PageEnterRequest, db: Session = Depends(get_db)):
    try:
        session = get_session_by_token(db, payload.session_token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    event = PageEvent(session_id=session.id, page=payload.page)
    db.add(event)
    db.commit()
    db.refresh(event)
    return {"event_id": event.id}


@router.post("/events/page-leave")
def log_page_leave(payload: PageLeaveRequest, db: Session = Depends(get_db)):
    try:
        session = get_session_by_token(db, payload.session_token)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    dwell_ms = max(int((payload.left_at - payload.entered_at).total_seconds() * 1000), 0)
    event = PageEvent(
        session_id=session.id,
        page=payload.page,
        entered_at=payload.entered_at,
        left_at=payload.left_at,
        dwell_ms=dwell_ms,
    )
    db.add(event)
    db.commit()
    return {"ok": True, "dwell_ms": dwell_ms}


@router.get("/chat/{session_token}", response_model=ChatHistoryResponse)
def get_chat_history(session_token: int, db: Session = Depends(get_db)):
    try:
        session = get_session_by_token(db, session_token)
        condition = session_condition(session)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    messages = [
        ChatMessageDTO(
            role=item.role,
            content=item.content,
            round_number=item.round_number,
            timestamp=item.timestamp,
        )
        for item in list_chat_messages(db, session)
    ]

    return ChatHistoryResponse(
        messages=messages,
        ai_round_count=session.ai_round_count,
        chat_finished=bool(session.chat_finished),
        stance=condition.stance,
        reply_speed=condition.reply_speed,
    )


@router.post("/chat/send", response_model=ChatSendResponse)
def send_chat_message(payload: ChatSendRequest, db: Session = Depends(get_db)):
    try:
        session = get_session_by_token(db, payload.session_token)
        condition = session_condition(session)
        user_msg, ai_msg, finished = send_user_message(db, session, payload.message)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"聊天服务异常：{exc}") from exc

    return ChatSendResponse(
        user_message=ChatMessageDTO(
            role=user_msg.role,
            content=user_msg.content,
            round_number=user_msg.round_number,
            timestamp=user_msg.timestamp,
        ),
        ai_message=(
            ChatMessageDTO(
                role=ai_msg.role,
                content=ai_msg.content,
                round_number=ai_msg.round_number,
                timestamp=ai_msg.timestamp,
            )
            if ai_msg
            else None
        ),
        ai_round_count=session.ai_round_count,
        chat_finished=finished,
        experiment_finished=bool(session.experiment_finished),
        completion_code=(resolve_completion_code(db, session) if session.experiment_finished else None),
        stance=condition.stance,
        reply_speed=condition.reply_speed,
    )


@router.post("/chat/send-stream")
def send_chat_message_stream(payload: ChatSendRequest):
    return StreamingResponse(
        stream_chat_events(payload.session_token, payload.message),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "Content-Encoding": "identity",
        },
    )
