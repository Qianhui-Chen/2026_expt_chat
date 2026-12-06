import unittest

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
            "1": ("support", "fast", "CB001"),
            "2": ("support", "slow", "CB002"),
            "3": ("oppose", "fast", "CB003"),
            "4": ("oppose", "slow", "CB004"),
        }
        with self.Session() as db:
            for entry_code, condition_values in expected.items():
                session, condition = start_session_from_entry_code(db, entry_code)
                self.assertEqual(
                    (condition.stance, condition.reply_speed, condition.completion_code),
                    condition_values,
                )
                self.assertEqual(resolve_completion_code(db, session), condition_values[2])

    def test_multiple_people_can_use_the_same_entry_code(self):
        with self.Session() as db:
            first, _ = start_session_from_entry_code(db, "1")
            second, _ = start_session_from_entry_code(db, "1")
            first_id, second_id = first.user_id, second.user_id
            first_code, second_code = first.completion_code, second.completion_code
        self.assertNotEqual(first_id, second_id)
        self.assertEqual(first_code, "CB001")
        self.assertEqual(second_code, "CB001")

    def test_invalid_entry_code_is_rejected(self):
        with self.Session() as db, self.assertRaises(ValueError):
            start_session_from_entry_code(db, "5")


if __name__ == "__main__":
    unittest.main()
