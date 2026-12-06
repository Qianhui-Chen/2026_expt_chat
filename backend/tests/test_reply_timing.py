import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models import ReplyTiming
from app.routes import log_reply_timing
from app.schemas import ReplyTimingRequest
from app.services import start_session_from_entry_code


class ReplyTimingTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.session, _ = start_session_from_entry_code(self.db, "2")

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def payload(self, **overrides):
        data = dict(
            session_token=self.session.id, turn_id="test-turn", round_number=1,
            sequence=1, status="waiting", sent_at="2026-12-06T12:00:00Z",
            planned_delay_ms=7000, char_interval_ms=40,
            events=[dict(name="waiting_started", elapsed_ms=0)],
        )
        data.update(overrides)
        return ReplyTimingRequest(**data)

    def test_completed_durations_and_old_snapshot_cannot_overwrite(self):
        log_reply_timing(self.payload(
            sequence=3, status="completed", first_visible_ms=7010,
            generation_finished_ms=9000, display_finished_ms=15000,
        ), self.db)
        log_reply_timing(self.payload(), self.db)
        log_reply_timing(self.payload(sequence=3), self.db)
        row = self.db.query(ReplyTiming).one()
        self.assertEqual(row.status, "completed")
        self.assertEqual(row.wait_ms, 7010)
        self.assertEqual(row.display_ms, 7990)
        self.assertEqual(row.total_ms, 15000)
        self.assertEqual(row.generation_finished_ms, 9000)

    def test_partial_round_has_no_fabricated_completion(self):
        log_reply_timing(self.payload(status="interrupted", first_visible_ms=7100), self.db)
        row = self.db.query(ReplyTiming).one()
        self.assertEqual(row.wait_ms, 7100)
        self.assertIsNone(row.total_ms)
        self.assertIsNone(row.display_ms)

    def test_invalid_order_is_rejected(self):
        with self.assertRaises(HTTPException):
            log_reply_timing(self.payload(first_visible_ms=8000, display_finished_ms=7000), self.db)

    def test_missing_session_is_rejected(self):
        with self.assertRaises(HTTPException):
            log_reply_timing(self.payload(session_token=99999), self.db)


if __name__ == "__main__":
    unittest.main()
