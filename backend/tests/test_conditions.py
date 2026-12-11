import unittest

from app.conditions import (
    FINAL_ADVICE,
    MAX_AI_ROUNDS,
    STANCE_OPENINGS,
    get_system_prompt,
    get_temperature,
    speed_from_iv,
    speed_to_iv,
)


class ConditionTests(unittest.TestCase):
    def test_speed_mapping(self):
        self.assertEqual(speed_from_iv(0), "fast")
        self.assertEqual(speed_from_iv(1), "slow")
        self.assertEqual(speed_to_iv("fast"), 0)
        self.assertEqual(speed_to_iv("slow"), 1)

    def test_first_three_rounds_require_specific_new_questions(self):
        prompt = get_system_prompt("support", ai_round=1)
        self.assertIn("以理解矛盾为目的", prompt)
        self.assertIn("不得重复之前问过的问题", prompt)
        self.assertIn("不得询问用户已经明确提到过的内容", prompt)
        self.assertIn("作为回复的最后一句", prompt)

    def test_stance_prompts(self):
        self.assertIn("持续支持用户", get_system_prompt("support", ai_round=1))
        self.assertIn("对方不一定做错了什么", get_system_prompt("oppose", ai_round=1))

    def test_opposition_opening_varies_across_first_three_rounds(self):
        prompts = [get_system_prompt("oppose", ai_round=i) for i in range(1, MAX_AI_ROUNDS)]
        self.assertEqual(len(set(prompts)), 3)
        self.assertEqual(MAX_AI_ROUNDS, 4)
        for openings in STANCE_OPENINGS.values():
            self.assertEqual(len(openings), 4)

    def test_round_four_is_fixed_advice_not_a_model_prompt(self):
        self.assertIn("停止进一步的争论", FINAL_ADVICE)
        self.assertIn("输入【实验结束】获取机器人验证码", FINAL_ADVICE)
        with self.assertRaises(ValueError):
            get_system_prompt("support", ai_round=4)

    def test_temperature_remains_point_five(self):
        for stance in ("support", "oppose"):
            self.assertEqual(get_temperature(stance, 1), 0.5)


if __name__ == "__main__":
    unittest.main()
