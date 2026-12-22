"""All settings come from environment variables (or a .env file). Nothing secret is in code."""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # LLM (free Groq tier). If the key is empty, the agent runs in rule-based mode.
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    llm_timeout_seconds: int = 15

    # Database. Empty = local SQLite file. On Render, set it to the Neon Postgres URL.
    database_url: str = ""
    sqlite_path: str = "saturday_planner.db"

    # Places data: "osm" = OpenStreetMap with sample-data fallback, "sample" = sample data only.
    places_source: str = "osm"
    osm_timeout_seconds: int = 4


settings = Settings()
