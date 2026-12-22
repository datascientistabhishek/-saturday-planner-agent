"""All settings come from environment variables (or a .env file). Nothing secret is in code."""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # LLM (free Groq tier). If the key is empty, the agent runs in rule-based mode.
    groq_api_key: str = ""
    # Groq's free tier limits tokens per minute PER MODEL, so we spread the work over two models:
    groq_model: str = "openai/gpt-oss-120b"       # bigger model: suggesting real places (needs world knowledge)
    groq_fast_model: str = "openai/gpt-oss-20b"   # smaller model: understanding text + writing explanations
    llm_timeout_seconds: int = 20

    # Database. Empty = local SQLite file. On Render, set it to the Neon Postgres URL.
    database_url: str = ""
    sqlite_path: str = "saturday_planner.db"

    # Places data: "osm" = OpenStreetMap with sample-data fallback, "sample" = sample data only.
    places_source: str = "osm"
    osm_timeout_seconds: int = 4


settings = Settings()
