"""Step 2 of the evaluation: score the saved agent outputs with DeepEval and write a report.

    cd backend
    python -m evals.run_eval                       # all metrics (LLM judge = free Groq model)
    python -m evals.run_eval --deterministic-only  # only the exact, free metrics (no judge calls)
    python -m evals.run_eval --only 01,04

Writes evals/report.md.
"""
import os

os.environ.setdefault("DEEPEVAL_TELEMETRY_OPT_OUT", "1")  # nothing is sent anywhere

import argparse  # noqa: E402
import json  # noqa: E402
from collections import defaultdict  # noqa: E402
from datetime import datetime  # noqa: E402
from pathlib import Path  # noqa: E402

from deepeval import evaluate  # noqa: E402
from deepeval.dataset import EvaluationDataset, Golden  # noqa: E402
from deepeval.evaluate import AsyncConfig, DisplayConfig, ErrorConfig  # noqa: E402
from deepeval.test_case import LLMTestCase, ToolCall  # noqa: E402

from evals.metrics import ConstraintMetric, OutcomeMetric, SourceCoverageMetric, ToolUseMetric, judge_metrics, plan_text  # noqa: E402

HERE = Path(__file__).parent


def load_dataset(only: str | None) -> EvaluationDataset:
    """The golden dataset as DeepEval Goldens."""
    goldens = []
    for g in json.loads((HERE / "goldens.json").read_text()):
        if only and g["id"].split("_")[0] not in only.split(","):
            continue
        goldens.append(Golden(
            name=g["id"], input=g["input"], expected_output=g["expected_output"],
            expected_tools=[ToolCall(name=t) for t in g["expected_tools"]],
            additional_metadata={**g["additional_metadata"], "category": g["category"], "expected_tools": g["expected_tools"]},
        ))
    return EvaluationDataset(goldens=goldens)


def to_test_case(golden: Golden, record: dict) -> LLMTestCase:
    """Golden + the agent's saved run -> a DeepEval test case."""
    final = record.get("after_answer") or record
    plan = final.get("result")
    output = plan_text(plan) if plan else (record.get("question") and json.dumps(record["question"])) or record.get("error") or "(no output)"
    return LLMTestCase(
        name=golden.name, input=golden.input, actual_output=output, expected_output=golden.expected_output,
        retrieval_context=final.get("retrieval_context") or ["(no research results)"],
        tools_called=[ToolCall(name=c["name"], input_parameters=c["args"]) for c in final.get("tools_called", [])],
        expected_tools=golden.expected_tools,
        metadata={"record": record, "golden": golden.additional_metadata},
    )


def run(test_cases, metrics):
    if not test_cases:
        return []
    result = evaluate(
        test_cases=test_cases, metrics=metrics,
        async_config=AsyncConfig(run_async=False),           # one at a time: free-tier rate limits
        error_config=ErrorConfig(ignore_errors=True),       # a judge hiccup must not stop the run
        display_config=DisplayConfig(print_results=False, show_indicator=True),
    )
    return result.test_results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only")
    parser.add_argument("--deterministic-only", action="store_true")
    args = parser.parse_args()

    outputs = json.loads((HERE / "results" / "outputs.json").read_text())
    dataset = load_dataset(args.only)
    plan_cases, other_cases, missing = [], [], []
    for golden in dataset.goldens:
        record = outputs.get(golden.name)
        if not record:
            missing.append(golden.name)
            continue
        case = to_test_case(golden, record)
        (plan_cases if golden.additional_metadata["expected_outcome"] == "result" else other_cases).append(case)

    deterministic = [OutcomeMetric(), ConstraintMetric(), ToolUseMetric(), SourceCoverageMetric(threshold=0.6)]
    judged = [] if args.deterministic_only else judge_metrics(__import__("evals.judge", fromlist=["GroqJudge"]).GroqJudge())
    results = run(plan_cases, deterministic + judged) + run(other_cases, [OutcomeMetric()])
    write_report(results, dataset, missing, judged_run=bool(judged))


def write_report(results, dataset, missing, judged_run):
    categories = {g.name: g.additional_metadata["category"] for g in dataset.goldens}
    metric_names = []
    for r in results:
        for m in r.metrics_data or []:
            if m.name not in metric_names:
                metric_names.append(m.name)
    lines = [
        "# Evaluation report",
        "",
        f"Generated {datetime.now().strftime('%Y-%m-%d %H:%M')} · DeepEval · judge: {'Groq qwen/qwen3.8-27b' if judged_run else 'none (deterministic only)'}",
        "",
        "| Golden | Category | " + " | ".join(metric_names) + " | Pass |",
        "|---|---|" + "---|" * len(metric_names) + "---|",
    ]
    passed, by_cat, by_metric = 0, defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    details = []
    for r in sorted(results, key=lambda r: r.name):
        cells = []
        data = {m.name: m for m in r.metrics_data or []}
        for name in metric_names:
            m = data.get(name)
            if not m:
                cells.append("–")
                continue
            ok = bool(m.success)
            by_metric[name][0] += ok
            by_metric[name][1] += 1
            cells.append(f"{'✅' if ok else '❌'} {m.score:.2f}" if m.score is not None else "⚠️ error")
            if not ok:
                details.append(f"- **{r.name} · {name}** ({m.score}): {(m.reason or m.error or '').strip()[:400]}")
        ok_all = all(bool(m.success) for m in r.metrics_data or [])
        passed += ok_all
        cat = categories.get(r.name, "?")
        by_cat[cat][0] += ok_all
        by_cat[cat][1] += 1
        lines.append(f"| {r.name} | {cat} | " + " | ".join(cells) + f" | {'✅' if ok_all else '❌'} |")
    lines += ["", f"**Overall: {passed}/{len(results)} goldens pass every metric.**", "", "## By metric", ""]
    lines += [f"- {name}: {ok}/{n} pass" for name, (ok, n) in by_metric.items()]
    lines += ["", "## By category", ""] + [f"- {cat}: {ok}/{n}" for cat, (ok, n) in sorted(by_cat.items())]
    if missing:
        lines += ["", f"Not run yet (no saved output): {', '.join(missing)}"]
    lines += ["", "## Why things failed", ""] + (details or ["Nothing failed."])
    (HERE / "report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines[:4 + len(results) + 4]))
    print(f"\nReport written to {HERE / 'report.md'}")


if __name__ == "__main__":
    main()
