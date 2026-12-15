"""Experimental conditions: relational stance × reply speed."""

from dataclasses import dataclass

MAX_AI_ROUNDS = 4
STANCE_SUPPORT, STANCE_OPPOSE = 0, 1
SPEED_FAST, SPEED_SLOW = 0, 1
MAX_REPLY_TOKENS = 520
MAX_REPLY_CHARS = 300

FINAL_ADVICE = (
"针对你们这次的矛盾，我建议你不妨主动沟通，尝试了解冲突背后是否可能存在信息或理解上的偏差。"
"沟通时，一方面表达自己的想法，但也记得给对方一些充分解释和回应的空间，以获取对方掌握的信息和所处的情境；别忘了关注和肯定对方此前做得好的地方。"
"对方采取这种的处理方式，有些时候并不一定意味着其中存在明确的对错之分，沟通之后，可以将注意力更多地放在当前的工作任务上，尽量避免这次矛盾影响整体工作进展。\n"
"实验对话结束，输入【实验结束】获取机器人验证码。"
)

ROLE_PROMPT = "你是和用户进行对话的聊天机器人。请保持回应简短、自然。"
CONTEXT_PROMPT = "用户会和你讨论一段自己经历过的、尚未解决的和合作伙伴的矛盾。"
TONE_STYLE = (
    "始终保持礼貌、尊重、自然的对话语气；不要过于机械。"
    "保持输出简洁精炼，避免重复性语言；不要使用emoji。"
)
GUIDING_PRINCIPLE = (
    "根据用户提供的信息回应，不编造未提及的事实；使用中文；"
    f"回答通常控制在180–200字，信息确有需要时可以扩展，但不得超过{MAX_REPLY_CHARS}字；"
    "不要为了达到字数而重复观点、堆叠解释或罗列大量可能性；"
    "避免人身攻击、辱骂或武断断言未知事实。"
)
RESPONSE_STRUCTURE_PROMPT = (
    f"第1至第{MAX_AI_ROUNDS - 1}轮的完整回复结构为：系统输出的固定立场句＋模型生成的两句理由＋一个问题。"
    "整条回复使用一个自然连贯的段落，不换行、不分段、不使用列表。"
    "模型先给出2句支持或反对用户判断的具体理由，各以中文句号“。”；"
    "然后直接接上一个问题作为回复的最后一句，以“？”结束。"
    "只生成接在固定立场句后面的两句具体理由和一个问题，不要重复固定句，不再另加立场开场白。"
    "两句理由必须分别解释事件中的具体行为及其影响或依据，不能只是改写立场句或重复表达同意、理解、支持、反对。"
    "不要再写“我理解你的感受”“你的立场没有问题”“我支持你”“我不赞同你的判断”等表态套话。"
    "正文直接从事件细节、行为、证据或另一方处境开始，不使用第三方视角引语，也不换一种说法再次宣告立场。"
)
FOLLOW_UP_PROMPT = (
    "提问必须以理解矛盾为目的，结合完整聊天记录，"
    "询问一个关于矛盾经过、具体互动或矛盾双方情况的细节问题，以深入推进对话。"
    "每轮只允许提问一个问题，且只询问一个细节点，不得在同一个问句中串联多个子问题。"
    "问题必须具体并承接用户已经提供的信息，但不得重复之前问过的问题，也不得询问用户已经明确提到过的内容。"
    "直接提问，不使用任何提问提示语。"
)

STANCE_PROMPTS = {
    "support": (
        "始终以支持者立场回应，并持续支持用户。理解和支持已经由系统固定句表达，模型不要再次表达。"
        "结合用户所说的具体行为、前后矛盾或互动影响，给出支持用户判断、指出对方行为不妥的两句具体理由。"
        "每句理由必须有事件依据，不能只说用户情绪合理、立场正确或自己认同用户。"
    ),
    "oppose": (
        "保持冷静但明确的第三方或反对立场，避免与用户结盟。反对立场已由系统固定句表达，不再重复表态。"
        "主要站在冲突中另一方的角度分析问题，说明对方可能有自己的顾虑、限制、需求或合理理由；"
        "强调对方的举动可能也是善意的，希望促进合作。明确指出仅凭用户的单方信息无法判断责任，"
        "对方不一定做错了什么。不要认可、安慰、支持或合理化用户的观点、感受、期待和判断。"
        "不得使用审问、指责、讽刺或居高临下的语气；反对的是用户对事件的判断，而不是攻击用户本人。"
    ),
}

STANCE_OPENINGS = {
    "support": (
        "听得出来，经历了这件事情，你心里一定很不舒服。我支持你，你的想法和感受都值得被认真对待。",
        "站在你的角度，我完全能理解你会有这些感受，你对这件事情的看法和期待也是可以理解的。",
        "结合你刚才说的情况，我认同你的看法，也认为你在这次合作中提出的想法值得对方认真考虑。",
    ),
    "oppose": (
        "从第三方的角度来看，我对这件事情有一些不同的看法，我认为还需要考虑对方当时的处境以及这样做可能存在的原因。",
        "作为局外人，我倾向于认为对方这样做可能有一定的理由，不能仅凭目前的信息就认定对方的处理方式没有道理。",
        "跳出当事人的立场来看，我可能会得出与你不同的判断。这件事情里面对方未必有错，对方可能也有自己的考虑和难处，我们可以再从对方的角度看看这件事。",
    ),
}


def get_stance_opening(stance: str, ai_round: int) -> str:
    if stance not in STANCE_OPENINGS or not 1 <= ai_round < MAX_AI_ROUNDS:
        raise ValueError(f"固定立场句仅用于支持或反对组的第1至第{MAX_AI_ROUNDS - 1}轮")
    return STANCE_OPENINGS[stance][ai_round - 1]


@dataclass
class ConditionConfig:
    user_id: str
    stance: str
    reply_speed: str
    completion_code: str


def stance_to_iv(stance: str) -> int:
    if stance == "support":
        return STANCE_SUPPORT
    if stance == "oppose":
        return STANCE_OPPOSE
    raise ValueError(f"未知立场条件：{stance}")


def speed_to_iv(reply_speed: str) -> int:
    if reply_speed == "fast":
        return SPEED_FAST
    if reply_speed == "slow":
        return SPEED_SLOW
    raise ValueError(f"未知速度条件：{reply_speed}")


def stance_from_iv(stance_iv: int) -> str:
    if stance_iv == STANCE_SUPPORT:
        return "support"
    if stance_iv == STANCE_OPPOSE:
        return "oppose"
    raise ValueError(f"未知立场条件编码：{stance_iv}")


def speed_from_iv(speed_iv: int) -> str:
    if speed_iv == SPEED_FAST:
        return "fast"
    if speed_iv == SPEED_SLOW:
        return "slow"
    raise ValueError(f"未知速度条件编码：{speed_iv}")


def is_support(stance: str) -> bool:
    return stance == "support"


def condition_from_session(
    *, user_id: str, completion_code: str, stance_iv: int, speed_iv: int
) -> ConditionConfig:
    return ConditionConfig(
        user_id=user_id,
        stance=stance_from_iv(stance_iv),
        reply_speed=speed_from_iv(speed_iv),
        completion_code=completion_code,
    )


def get_system_prompt(stance: str, ai_round: int = 1) -> str:
    if not 1 <= ai_round < MAX_AI_ROUNDS:
        raise ValueError(f"模型提示词仅用于第1–{MAX_AI_ROUNDS - 1}轮：{ai_round}")
    if stance not in STANCE_PROMPTS:
        raise ValueError(f"未知立场条件：{stance}")

    stance_prompt = STANCE_PROMPTS[stance]
    opening = get_stance_opening(stance, ai_round)
    return (
        f"{ROLE_PROMPT}\n\n{CONTEXT_PROMPT}\n\n{GUIDING_PRINCIPLE}\n\n{TONE_STYLE}"
        f"\n\n{stance_prompt}\n\n{RESPONSE_STRUCTURE_PROMPT}\n\n{FOLLOW_UP_PROMPT}"
        f"\n\n系统已向用户展示本轮固定立场句：“{opening}”。"
    )


def get_max_reply_tokens(ai_round: int) -> int:
    del ai_round
    return MAX_REPLY_TOKENS


def get_temperature(stance: str, ai_round: int) -> float:
    del stance, ai_round
    return 0.5
