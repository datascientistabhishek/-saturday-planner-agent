"""Pydantic models: the shape of data coming in from the user and going to the LLM."""
from typing import Literal

from pydantic import BaseModel, Field

INTERESTS = ["food", "coffee", "music", "walks", "nature", "art", "history", "books", "culture", "nightlife"]


class PlanRequest(BaseModel):
    """What the frontend sends. Either fill the form fields, or just send `text`."""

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
    """The agent's understanding of the user. Also used as the LLM's structured-output schema."""

    city: str | None = Field(None, description="City name, or null if not stated")
    budget: float | None = Field(None, description="Total budget in local currency, or null")
    minutes: int | None = Field(None, description="Free time in minutes, e.g. '4 hours' = 240")
    start_time: str = Field("11:00", description="Start time HH:MM (24h); 11:00 if not stated")
    energy: Literal["low", "medium", "high"] = Field("medium", description="low if tired/lazy, high if energetic")
    interests: list[str] = Field(default_factory=list, description=f"Only from: {', '.join(INTERESTS)}")
    vegetarian: bool = Field(False, description="True if vegetarian/vegan/pure veg is asked")
    avoid_crowds: bool = Field(False, description="True if they want quiet / no crowds")
    no_alcohol: bool = Field(False, description="True if they want no alcohol / no bars")
    other_constraints: list[str] = Field(default_factory=list, description="Constraints that fit no field above")


class SuggestedPlace(BaseModel):
    name: str = Field(description="Real, well-known place name in this city")
    category: Literal["park", "garden", "museum", "gallery", "arts_centre", "theatre", "bookstore", "heritage", "restaurant", "cafe"]
    lat: float = Field(description="Approximate latitude")
    lon: float = Field(description="Approximate longitude")
    price: int = Field(description="Typical cost per person in INR (0 if free)")
    veg: Literal["only", "yes", "no", "n/a"] = Field(description="Food places: only=pure veg, yes=has veg options; n/a for activities")
    crowd: Literal["low", "medium", "high"] = Field(description="How crowded it usually is on a Saturday")
    note: str = Field(description="Short factual description, max 12 words")


class PlaceSuggestions(BaseModel):
    """Used only when OpenStreetMap is unavailable and we have no sample data for the city."""

    places: list[SuggestedPlace]


class StopExplanation(BaseModel):
    place_id: str
    why: str = Field(description="1-2 sentences on why this stop fits the user. No numbers, prices or times.")


class Explanations(BaseModel):
    """Structured output the LLM returns when explaining a plan."""

    summary: str = Field(description="One warm sentence summarising the day. No numbers.")
    stops: list[StopExplanation]
