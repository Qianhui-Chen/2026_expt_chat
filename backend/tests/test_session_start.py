import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.services import resolve_completion_code, start_session_from_entry_code


class SessionStartTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)

    def test_entry_codes_map_to_requested_conditions(self):
        expected = {
            "1": ("support", "fast"),
            "2": ("support", "slow"),
            "3": ("oppose", "fast"),
            "4": ("oppose", "slow"),
        }
        with self.Session() as db:
            for entry_code, condition_values in expected.items():
                session, condition = start_session_from_entry_code(db, entry_code)
                self.assertEqual(session.entry_code, int(entry_code))
                self.assertEqual(
                    (condition.stance, condition.reply_speed),
                    condition_values,
                )
                self.assertRegex(condition.completion_code, rf"^CB{entry_code}-[0-9]{{4}}$")
                self.assertEqual(resolve_completion_code(db, session), condition.completion_code)

    def test_multiple_people_can_use_the_same_entry_code(self):
        with self.Session() as db:
            first, _ = start_session_from_entry_code(db, "1")
            second, _ = start_session_from_entry_code(db, "1")
            first_id, second_id = first.user_id, second.user_id
            first_code, second_code = first.completion_code, second.completion_code
        self.assertNotEqual(first_id, second_id)
        self.assertNotEqual(first_code, second_code)
        self.assertRegex(first_code, r"^CB1-[0-9]{4}$")
        self.assertRegex(second_code, r"^CB1-[0-9]{4}$")

    def test_collision_retries_and_preserves_leading_zeroes(self):
        with patch("app.services.secrets.SystemRandom.shuffle"), self.Session() as db:
            first, _ = start_session_from_entry_code(db, "2")
            second, _ = start_session_from_entry_code(db, "2")
            self.assertEqual(first.completion_code, "CB2-0000")
            self.assertEqual(second.completion_code, "CB2-0001")

    def test_invalid_entry_code_is_rejected(self):
        with self.Session() as db, self.assertRaises(ValueError):
            start_session_from_entry_code(db, "5")


if __name__ == "__main__":
    unittest.main()
