import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.conditions import FINAL_ADVICE, STANCE_OPENINGS, get_stance_opening, speed_to_iv, stance_to_iv
from app.database import Base
from app.models import ChatMessage, UserSession
from app.services import (
    _build_chat_messages,
    _filter_oppose_reply,
    _generate_ai_reply,
    _reply_errors,
    _without_repeated_opening,
    stream_chat_events,
    send_user_message,
)


class ChatContextTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)

    def _session(self, stance: str = "support", speed: str = "fast") -> UserSession:
        code = {
            ("support", "fast"): "CB001",
            ("support", "slow"): "CB002",
            ("oppose", "fast"): "CB003",
            ("oppose", "slow"): "CB004",
        }[(stance, speed)]
        return UserSession(
            user_id=f"test-{stance}-{speed}",
            completion_code=code,
            emotion=stance_to_iv(stance),
            position=speed_to_iv(speed),
            emotion_label=stance,
            position_label=speed,
            ai_round_count=0,
        )

    def test_both_speed_groups_receive_the_same_prompt_and_full_history(self):
        prompts = []
        for speed in ("fast", "slow"):
            with self.subTest(speed=speed), self.Session() as db:
                session = self._session("support", speed)
                db.add(session)
                db.commit()
                db.add(ChatMessage(session_id=session.id, role="user", content="第一条"))
                db.commit()
                messages = _build_chat_messages(db, session)
                prompts.append(messages[0]["content"])
                self.assertEqual(messages[-1]["content"], "第一条")
        self.assertEqual(prompts[0], prompts[1])

    def test_reply_requires_one_question_at_the_end(self):
        session = self._session()
        valid = "我理解你的感受，也会支持你。对方当时具体说了什么？"
        self.assertEqual(_reply_errors(valid, session), [])
        errors = _reply_errors("我理解你的感受，也会支持你。", session)
        self.assertIn("第1至第3轮每轮必须以一个具体的细节问题结束", errors)

    def test_round_four_is_identical_for_all_groups(self):
        with self.Session() as db:
            for stance in ("support", "oppose"):
                for speed in ("fast", "slow"):
                    session = self._session(stance, speed)
                    session.ai_round_count = 3
                    self.assertEqual(_generate_ai_reply(db, session), FINAL_ADVICE)

    def test_any_message_after_round_four_finishes_without_ai_reply(self):
        with self.Session() as db:
            session = self._session()
            session.ai_round_count = 4
            db.add(session)
            db.commit()
            user_message, ai_message, finished = send_user_message(db, session, "任何内容")
            self.assertEqual(user_message.content, "任何内容")
            self.assertIsNone(ai_message)
            self.assertTrue(finished)
            self.assertTrue(session.chat_finished)
            self.assertTrue(session.experiment_finished)

    def test_fourth_stream_returns_fixed_advice_then_accepts_completion_input(self):
        with self.Session() as db:
            session = self._session("oppose", "slow")
            session.ai_round_count = 3
            db.add(session)
            db.commit()
            token = session.id
            with patch("app.services.SessionLocal", return_value=db), \
                 patch("app.services._create_chat_completion") as generate, \
                 patch("app.services._stream_llm_tokens") as stream:
                advice_events = "".join(stream_chat_events(token, "补充矛盾细节"))
                self.assertIn(FINAL_ADVICE.replace("\n", "\\n"), advice_events)
                self.assertIn('"ai_round_count": 4', advice_events)
                self.assertIn('"chat_finished": false', advice_events)
                completion_events = "".join(stream_chat_events(token, "好的"))
                self.assertNotIn("event: token", completion_events)
                self.assertIn('"completion_code": "CB004"', completion_events)
                self.assertIn('"experiment_finished": true', completion_events)
                generate.assert_not_called()
                stream.assert_not_called()

    def test_opposition_filter_preserves_challenge(self):
        draft = "你的感受确实合理，但我不赞同这个判断，对方不一定做错了什么。"
        filtered = "我不赞同这个判断，对方不一定做错了什么。"
        with patch("app.services._create_chat_completion", return_value=filtered):
            result = _filter_oppose_reply(object(), draft, 520)
        self.assertEqual(result, filtered)

    def test_opposition_uses_exactly_two_calls_even_when_draft_fails_rules(self):
        draft = "我理解你的感受，你没有错。"
        reviewed = "作为第三方，我不赞同这个判断，对方可能有其他考虑。对方当时说了什么？"
        with self.Session() as db:
            session = self._session("oppose")
            db.add(session)
            db.commit()
            with patch("app.services._is_llm_configured", return_value=True), \
                 patch("app.services._get_llm_client", return_value=object()), \
                 patch("app.services._create_chat_completion", side_effect=[draft, reviewed]) as create:
                self.assertEqual(_generate_ai_reply(db, session), get_stance_opening("oppose", 1) + reviewed)
            self.assertEqual(create.call_count, 2)
            review_input = create.call_args.args[1][-1]["content"]
            self.assertIn(draft, review_input)
            self.assertIn("rule_findings", review_input)

    def test_stream_uses_only_one_review_after_generation(self):
        reviewed = "作为第三方，我不赞同这个判断，对方可能有其他考虑。对方当时说了什么？"
        with self.Session() as db:
            session = self._session("oppose")
            db.add(session)
            db.commit()
            with patch("app.services.SessionLocal", return_value=db), \
                 patch("app.services._is_llm_configured", return_value=True), \
                 patch("app.services.stream_ai_reply_tokens", return_value=iter(["我理解你的感受。"])), \
                 patch("app.services._stream_llm_tokens", return_value=iter([reviewed])) as create:
                events = "".join(stream_chat_events(session.id, "朋友迟到了"))
            self.assertEqual(create.call_count, 1)
            self.assertIn(reviewed, events)

    def test_support_stream_yields_before_generation_finishes(self):
        def tokens():
            yield "对方应当回应具体分歧。"
            raise ValueError("后续生成中断")
        with self.Session() as db:
            session = self._session()
            db.add(session)
            db.commit()
            with patch("app.services.SessionLocal", return_value=db), \
                 patch("app.services._is_llm_configured", return_value=True), \
                 patch("app.services.stream_ai_reply_tokens", side_effect=lambda *_: tokens()), \
                 patch("app.services._create_chat_completion") as create:
                events = iter(stream_chat_events(session.id, "朋友迟到了"))
                self.assertIn("stream-open", next(events))
                self.assertIn("user_message", next(events))
                self.assertIn("thinking", next(events))
                self.assertIn(get_stance_opening("support", 1), next(events))
                self.assertIn("对方应当回应具体分歧。", next(events))
                self.assertIn("后续生成中断", next(events))
                create.assert_not_called()

    def test_repeated_understanding_is_removed_across_chunks(self):
        output = "".join(_without_repeated_opening(iter([
            "我理解你", "的感受，", "对方先说是自己画的，", "后来却改口，前后解释不一致。",
        ])))
        self.assertEqual(output, "对方先说是自己画的，后来却改口，前后解释不一致。")

    def test_specific_reason_is_preserved(self):
        text = "对方没有回应任务安排的具体问题。这样的沟通方式会阻碍协作。你们原先怎样分工？"
        self.assertEqual("".join(_without_repeated_opening(iter(text))), text)

    def test_all_fixed_openings_are_removed_for_every_chunk_boundary(self):
        reason = "双方尚未明确共同的选择标准。争论可能忽略了彼此的依据。你们如何比较方案？"
        for group in STANCE_OPENINGS.values():
            for opening in group:
                text = opening + " " + opening + reason
                for split in range(1, len(text)):
                    with self.subTest(opening=opening, split=split):
                        result = "".join(_without_repeated_opening(iter([text[:split], text[split:]])))
                        self.assertEqual(result, reason)

    def test_both_stances_send_fixed_opening_before_calling_model(self):
        for stance in ("support", "oppose"):
            with self.subTest(stance=stance), self.Session() as db:
                session = self._session(stance)
                db.add(session)
                db.commit()
                with patch("app.services.SessionLocal", return_value=db), \
                     patch("app.services.stream_ai_reply_tokens") as generate:
                    events = stream_chat_events(session.id, "朋友迟到了")
                    next(events)
                    next(events)
                    next(events)
                    self.assertIn(get_stance_opening(stance, 1), next(events))
                    generate.assert_not_called()
                    events.close()

    def test_review_failure_does_not_return_unfiltered_draft(self):
        with patch("app.services._create_chat_completion", side_effect=ValueError("审核失败")):
            with self.assertRaises(ValueError):
                _filter_oppose_reply(object(), "你的感受合理，你没有错。", 520)


if __name__ == "__main__":
    unittest.main()
