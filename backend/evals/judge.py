"""The evaluation judge: a free Groq model plugged into DeepEval.

DeepEval's LLM-based metrics (GEval, Faithfulness) need a "judge" LLM. By default that is OpenAI (paid),
so we wrap Groq's free tier in DeepEval's custom-model interface (DeepEvalBaseLLM).

The judge is a different model family (Qwen) from the agent (gpt-oss), so the agent is not grading itself.
"""
import asyncio
import json
import re

from deepeval.models import DeepEvalBaseLLM
from langchain_groq import ChatGroq
from pydantic import BaseModel

from app.config import settings

JUDGE_MODEL = "qwen/qwen3.8-27b"


class GroqJudge(DeepEvalBaseLLM):
    def __init__(self, model: str = JUDGE_MODEL):
        self.model_name = model
        self.chat = ChatGroq(model=model, api_key=settings.groq_api_key, temperature=0,
                             max_retries=6, timeout=60, reasoning_effort="none")

    def load_model(self):
        return self.chat

    def get_model_name(self) -> str:
        return f"groq/{self.model_name}"

    def generate(self, prompt: str, schema: type[BaseModel] | None = None):
        """DeepEval passes a Pydantic `schema` when it needs structured output; we must return that type."""
        if schema is None:
            return self.chat.invoke(prompt).content
        try:
            return self.chat.with_structured_output(schema, method="json_schema").invoke(prompt)
        except Exception:
            # Fallback: ask for plain JSON and parse it ourselves.
            text = self.chat.invoke(prompt + "\n\nRespond with only a JSON object.").content
            match = re.search(r"\{.*\}", text, re.DOTALL)
            return schema.model_validate(json.loads(match.group(0) if match else text))

    async def a_generate(self, prompt: str, schema: type[BaseModel] | None = None):
        return await asyncio.to_thread(self.generate, prompt, schema)
