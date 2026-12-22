"""Pydantic models: data from the user, and the structured outputs we ask the LLM for."""
from pydantic import BaseModel, Field


class PlanRequest(BaseModel):
    """What the frontend sends. Fill the form fields, or just send `text`."""

    city: str = Field("", max_length=80)
    budget: float | None = Field(None, ge=0, le=1_000_000)
    available_time: str = Field("", max_length=80)
    mood: str = Field("", max_length=300)
    interests: list[str] = Field(default_factory=list, max_length=10)
    constraints: list[str] = Field(default_factory=list, max_length=10)
    text: str = Field("", max_length=1000)  # free-text option ("conversational feel")


class Answers(BaseModel):
    """Answers to the agent's clarifying questions."""

    city: str = Field("", max_length=80)
    available_time: str = Field("", max_length=80)


class Preferences(BaseModel):
    """The agent's understanding of the user (LLM structured output)."""

    city: str | None = Field(None, description="Place the user wants to spend Saturday in (city, town or region), or null")
    budget: float | None = Field(None, description="Total budget in INR, or null if not given")
    minutes: int | None = Field(None, description="Free time in minutes, e.g. '4 hours' = 240, or null")
    start_time: str = Field("11:00", description="Start time HH:MM (24h); 11:00 if not stated")
    mood: str = Field("", description="Short description of the user's mood/energy")
    interests: list[str] = Field(default_factory=list, description="What they enjoy, in a few words each")
    vegetarian: bool = Field(False, description="True if vegetarian/vegan/pure veg is asked")
    vegan: bool = Field(False, description="True if vegan is asked")
    avoid_crowds: bool = Field(False, description="True if they want quiet / no crowds")
    no_alcohol: bool = Field(False, description="True if they want no alcohol / no bars")
    other_constraints: list[str] = Field(default_factory=list, description="Any other constraints, in a few words each")


class Stop(BaseModel):
    name: str = Field(description="Exact name of a real place found in the research")
    kind: str = Field(description="activity or food")
    start: str = Field(description="Arrival time HH:MM (24h)")
    end: str = Field(description="Leaving time HH:MM (24h)")
    price_per_person: int = Field(description="Estimated cost per person in INR (0 if free)")
    vegetarian_friendly: bool | None = Field(description="For food stops: true if it has good vegetarian options; null for activities")
    serves_alcohol: bool = Field(description="True if this place is mainly a bar/pub/brewery")
    why: str = Field(description="1-2 sentences: why this fits the user's mood, interests and constraints")
    source_url: str | None = Field(description="URL from the research that supports this place, or null")


class DraftPlan(BaseModel):
    """The itinerary the LLM drafts from its research."""

    summary: str = Field(description="One warm sentence summarising the day")
    stops: list[Stop] = Field(description="2-5 stops in visiting order")
    tradeoffs: list[str] = Field(default_factory=list, description="Honest trade-offs, e.g. 'slightly over budget but fits your mood better'")
    weather_note: str | None = Field(None, description="One sentence on Saturday's weather and how the plan accounts for it")
