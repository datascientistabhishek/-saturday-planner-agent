"""All settings come from environment variables (or a .env file). Nothing secret is in code."""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # LLM (Groq free tier). Groq limits tokens per minute PER MODEL, so we split the work:
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"       # drafting the final plan (the hardest reasoning step)
    groq_fast_model: str = "openai/gpt-oss-20b"   # understanding the request + the research loop
    # Free tier = 100 requests/day PER MODEL. When one model's quota is used up, the next one takes over.
    groq_backup_model: str = "qwen/qwen3.8-27b"
    llm_timeout_seconds: int = 30

    # Web search (Tavily free tier: 1,000 searches/month, no card). Empty = Groq browser search backup.
    tavily_api_key: str = ""
    max_searches: int = 4                         # cap per plan, to stay within free quotas

    # Database. Empty = local SQLite file. On Render: the Neon Postgres URL.
    database_url: str = ""
    sqlite_path: str = "saturday_planner.db"

    http_timeout_seconds: int = 10


settings = Settings()
