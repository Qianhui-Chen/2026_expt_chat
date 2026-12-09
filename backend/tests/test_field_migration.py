import unittest
from unittest.mock import patch

from sqlalchemy import create_engine, inspect, text

from app.database import Base
from app.migrations import run_migrations
from app.services import start_session_from_entry_code
from sqlalchemy.orm import Session


class FieldMigrationTests(unittest.TestCase):
    def test_entry_code_is_backfilled_for_known_user_id_format(self):
        engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            session, _ = start_session_from_entry_code(db, "3")
            session_id = session.id
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE user_sessions DROP COLUMN entry_code"))
        with patch("app.migrations.engine", engine):
            run_migrations()
        with Session(engine) as db:
            from app.models import UserSession
            self.assertEqual(db.get(UserSession, session_id).entry_code, 3)

    def test_new_names_are_rolled_back_and_values_preserved(self):
        engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            session, _ = start_session_from_entry_code(db, "2")
            session_id = session.id
        with engine.begin() as conn:
            for new, old in (("stance", "emotion"), ("reply_speed", "position"),
                             ("stance_label", "emotion_label"), ("reply_speed_label", "position_label")):
                conn.execute(text(f"ALTER TABLE user_sessions RENAME COLUMN {old} TO {new}"))
        with patch("app.migrations.engine", engine):
            run_migrations()
            run_migrations()
        columns = {item["name"] for item in inspect(engine).get_columns("user_sessions")}
        self.assertTrue({"emotion", "position", "emotion_label", "position_label"} <= columns)
        self.assertTrue({"stance", "reply_speed", "stance_label", "reply_speed_label"}.isdisjoint(columns))
        with Session(engine) as db:
            from app.models import UserSession
            session = db.get(UserSession, session_id)
            self.assertEqual((session.emotion, session.position, session.emotion_label, session.position_label),
                             (0, 1, "support", "slow"))

