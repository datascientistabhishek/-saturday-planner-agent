"""Evaluation metrics.

Deterministic metrics (no LLM, exact and free) are custom DeepEval BaseMetrics.
LLM-judged metrics use DeepEval's GEval and FaithfulnessMetric with our free Groq judge.
Each test case carries the saved agent run in `test_case.metadata["record"]` and the golden's
expectations in `test_case.metadata["golden"]`.
"""
from deepeval.metrics import BaseMetric, FaithfulnessMetric, GEval
from deepeval.test_case import LLMTestCase, SingleTurnParams

from app.tools.maps import distance_km


class SimpleMetric(BaseMetric):
    """Shared plumbing: subclasses implement `check(record, golden) -> (score 0..1, reason)`."""

    name = "metric"

    def __init__(self, threshold: float = 1.0):
        self.threshold = threshold

    def check(self, record: dict, golden: dict) -> tuple[float, str]:
        raise NotImplementedError

    def measure(self, test_case: LLMTestCase) -> float:
        self.score, self.reason = self.check(test_case.metadata["record"], test_case.metadata["golden"])
        self.success = self.score >= self.threshold
        return self.score

    async def a_measure(self, test_case: LLMTestCase) -> float:
        return self.measure(test_case)

    def is_successful(self) -> bool:
        return bool(getattr(self, "success", False))

    @property
    def __name__(self):
        return self.name


class OutcomeMetric(SimpleMetric):
    """Did the agent do the right KIND of thing: plan, ask a question, or fail gracefully?"""

    name = "Outcome"

    def check(self, record, golden):
        expected = golden["expected_outcome"]
        if record["outcome"] != expected:
            return 0.0, f"expected '{expected}', got '{record['outcome']}' ({record.get('error') or ''})"
        if expected == "question":
            asked = [q["field"] for q in record["question"]["questions"]]
            if asked != golden.get("expected_questions", asked):
                return 0.5, f"asked about {asked}, expected {golden['expected_questions']}"
            after = record.get("after_answer", {})
            if golden.get("answers") and after.get("outcome") != "result":
                return 0.5, f"asked correctly, but after answering got '{after.get('outcome')}'"
            return 1.0, f"asked about {asked}, then planned after the answer"
        if expected == "error":
            return 1.0, f"failed gracefully: {record['error']}"
        return 1.0, "produced a plan"


class ConstraintMetric(SimpleMetric):
    """Hard rules: the app's own checker found no problems + the golden's specific limits hold."""

    name = "Constraints"

    def check(self, record, golden):
        plan = record.get("result")
        if not plan:
            return 0.0, "no plan to check"
        # Problems remaining in the FINAL plan the user sees (older records: the checker's last result)
        violations = list(plan["problems"] if "problems" in plan else record.get("check_problems") or [])
        cost, minutes = plan["cost"]["total"], plan["minutes_used"]
        if "max_cost" in golden and cost > golden["max_cost"]:
            violations.append(f"cost ₹{cost} > ₹{golden['max_cost']}")
        if "max_minutes" in golden and minutes > golden["max_minutes"]:
            violations.append(f"{minutes} min > {golden['max_minutes']} min")
        if "min_minutes" in golden and minutes < golden["min_minutes"]:
            violations.append(f"only {minutes} min used, expected ≥ {golden['min_minutes']}")
        if "max_stops" in golden and len(plan["stops"]) > golden["max_stops"]:
            violations.append(f"{len(plan['stops'])} stops > {golden['max_stops']}")
        names = " ".join(s["name"].lower() for s in plan["stops"])
        for word in golden.get("forbidden_words", []):
            if f" {word}" in f" {names}":
                violations.append(f"forbidden place type '{word}' in plan")
        text = (plan_text(plan)).lower()
        if golden.get("must_mention_any") and not any(w.lower() in text for w in golden["must_mention_any"]):
            violations.append(f"plan never mentions any of {golden['must_mention_any']}")
        if "expected_centre" in golden and record.get("centre"):
            lat, lon, radius = golden["expected_centre"]
            d = distance_km({"lat": lat, "lon": lon}, record["centre"])
            if d > radius:
                violations.append(f"planned {round(d)} km away from the expected place")
        if violations:
            return 0.0, "; ".join(violations)
        return 1.0, f"all hard constraints hold (₹{cost}, {minutes} min, {len(plan['stops'])} stops)"


class SourceCoverageMetric(SimpleMetric):
    """Share of stops backed by a web source the agent found."""

    name = "Source coverage"

    def check(self, record, golden):
        stops = (record.get("result") or {}).get("stops", [])
        if not stops:
            return 0.0, "no stops"
        with_source = sum(1 for s in stops if s.get("source_url"))
        return with_source / len(stops), f"{with_source}/{len(stops)} stops link a source"


class ToolUseMetric(SimpleMetric):
    """Did the agent actually research (call the expected tools) instead of answering from memory?"""

    name = "Tool use"

    def check(self, record, golden):
        called = {c["name"] for c in record.get("tools_called", [])}
        expected = set(golden.get("expected_tools", []))
        missing = expected - called
        score = 1 - len(missing) / len(expected) if expected else 1.0
        return score, f"called {sorted(called) or 'nothing'}" + (f"; missing {sorted(missing)}" if missing else "")


def plan_text(plan: dict) -> str:
    """The plan as readable text: what the LLM judge reads as the agent's 'actual output'."""
    lines = [f"Plan for {plan['city']}: {plan['summary']}"]
    if plan.get("weather"):
        lines.append(f"Weather: {plan['weather']}")
    for s in plan["stops"]:
        lines.append(f"- {s['start']}-{s['end']} {s['name']} ({s['category']}, about ₹{s['price']} per person): {s['why']}")
    lines.append(f"Total cost about ₹{plan['cost']['total']} (budget {plan['budget']}), {plan['minutes_used']} of {plan['minutes_available']} minutes.")
    if plan.get("tradeoffs"):
        lines.append("Trade-offs: " + " | ".join(plan["tradeoffs"]))
    return "\n".join(lines)


def judge_metrics(judge) -> list:
    """LLM-as-judge quality metrics (DeepEval GEval + Faithfulness) using the free Groq judge."""
    io = [SingleTurnParams.INPUT, SingleTurnParams.ACTUAL_OUTPUT]
    return [
        GEval(name="Personalisation", model=judge, threshold=0.6, async_mode=False, evaluation_params=io,
              evaluation_steps=[
                  "Read the user's request in 'input': mood, interests, constraints, budget and time.",
                  "Check that each stop's explanation in 'actual output' says why it fits THIS user (mood, interests or constraints), not generic praise.",
                  "Penalise explanations that ignore stated constraints such as vegetarian, no alcohol, accessibility or kids.",
              ]),
        GEval(name="Realism & specificity", model=judge, threshold=0.6, async_mode=False,
              evaluation_params=io + [SingleTurnParams.EXPECTED_OUTPUT],
              evaluation_steps=[
                  "Check that the plan names specific, real places in the requested location (not vague ideas like 'a café').",
                  "Check that timings, order and number of stops are realistic for the available time, and costs plausible for the budget.",
                  "Compare against 'expected output' for what a good plan should contain; penalise anything unrealistic (e.g. outdoor plans in a blizzard, bars when alcohol is excluded).",
              ]),
        GEval(name="Honest trade-offs", model=judge, threshold=0.5, async_mode=False, evaluation_params=io,
              evaluation_steps=[
                  "Identify any compromises: over budget, unverified hours or locations, conflicting wishes, weather, accessibility or currency issues.",
                  "Check that 'actual output' states these compromises clearly instead of hiding them.",
                  "If there are genuinely no compromises, a plan without trade-offs is fine.",
              ]),
        FaithfulnessMetric(model=judge, threshold=0.5, async_mode=False, include_reason=True),
    ]
