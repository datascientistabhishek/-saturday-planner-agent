"""Rule-based understanding of the user's request (no LLM needed).

Used in two ways:
1. For structured form input, rules are often enough on their own.
2. As the fallback when the LLM is unavailable (no key, quota used up, bad output).
"""
import re

from app.models import INTERESTS, PlanRequest, Preferences

INTEREST_WORDS = {
    "food": ["food", "eat", "lunch", "dinner", "brunch", "breakfast", "snacks", "dosa", "foodie"],
    "coffee": ["coffee", "cafe", "café", "tea", "chai"],
    "music": ["music", "concert", "gig", "jazz", "band", "live music"],
    "walks": ["walk", "walks", "walking", "stroll", "wander"],
    "nature": ["nature", "park", "garden", "lake", "outdoors", "greenery"],
    "art": ["art", "gallery", "painting", "exhibition"],
    "history": ["history", "heritage", "monument", "palace", "fort"],
    "books": ["book", "books", "bookstore", "reading", "library"],
    "culture": ["culture", "museum", "theatre", "theater", "dance"],
    "nightlife": ["nightlife", "pub", "bar", "drinks", "club", "brewery"],
}
LOW_ENERGY = ["tired", "exhausted", "lazy", "drained", "sleepy", "chill", "relax", "calm", "slow"]
HIGH_ENERGY = ["energetic", "excited", "adventurous", "active", "pumped"]
KNOWN_CITIES = ["bangalore", "bengaluru", "mumbai", "bombay", "delhi", "new delhi", "pune", "hyderabad", "chennai", "kolkata", "jaipur", "goa"]


def has_word(text: str, word: str) -> bool:
    return re.search(rf"\b{re.escape(word)}\b", text, re.IGNORECASE) is not None


def parse_minutes(text: str) -> int | None:
    """'4 hours' -> 240, '90 mins' -> 90, '2-6pm' -> 240, 'afternoon' -> 240."""
    t = text.lower()
    m = re.search(r"(\d{1,2})\s*(am|pm)?\s*(?:-|to)\s*(\d{1,2})\s*(am|pm)", t)
    if m:
        start, end = int(m.group(1)), int(m.group(3))
        if m.group(4) == "pm" and end < 12:
            end += 12
        if (m.group(2) or m.group(4)) == "pm" and start < 12 and start + 12 <= end:
            start += 12
        if end > start:
            return (end - start) * 60
    hours = re.search(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b", t)
    mins = re.search(r"(\d+)\s*(?:minutes?|mins?)\b", t)
    if hours or mins:
        return int(float(hours.group(1)) * 60 if hours else 0) + int(mins.group(1) if mins else 0)
    if "full day" in t or "whole day" in t:
        return 480
    if "half day" in t or "afternoon" in t or "evening" in t:
        return 240
    if re.fullmatch(r"\s*\d{1,2}\s*", t):  # a bare "3" in the time field means hours
        return int(t) * 60
    return None


def parse_start_time(text: str) -> str | None:
    m = re.search(r"(\d{1,2})\s*(am|pm)?\s*(?:-|to)\s*\d{1,2}\s*(am|pm)", text.lower())
    if m:
        hour = int(m.group(1))
        if (m.group(2) or m.group(3)) == "pm" and hour < 12:
            hour += 12
        return f"{hour:02d}:00"
    if "afternoon" in text.lower():
        return "14:00"
    if "evening" in text.lower():
        return "17:00"
    return None


def parse_budget(text: str) -> float | None:
    t = text.lower().replace(",", "")
    m = re.search(r"(?:₹|rs\.?|inr|budget(?: of| is)?|under|upto|up to)\s*(\d+)\s*(k)?", t) or re.search(r"(\d+)\s*(k)?\s*(?:rupees|rs|inr)\b", t)
    if not m:
        return None
    return float(m.group(1)) * (1000 if m.group(2) else 1)


def find_interests(text: str) -> list[str]:
    return [name for name, words in INTEREST_WORDS.items() if any(has_word(text, w) for w in words)]


def parse_request(req: PlanRequest) -> tuple[Preferences, list[str]]:
    """Returns the preferences plus a list of phrases the rules did NOT understand
    (the LLM is only asked for help when this list is non-empty or the input is free text)."""
    unknown: list[str] = []
    text = req.text.strip()

    if text:  # free-text mode: extract what we can with patterns
        city = next((c.title() for c in KNOWN_CITIES if has_word(text, c)), None)
        prefs = Preferences(
            city=city,
            budget=parse_budget(text),
            minutes=parse_minutes(text),
            start_time=parse_start_time(text) or "11:00",
            interests=find_interests(text),
        )
        mood = text
        constraint_text = text
        unknown.append("free text")
    else:  # form mode: each field is already separated
        interests = []
        for item in req.interests:
            found = find_interests(item)
            interests += found if found else []
            if not found:
                unknown.append(item)
        prefs = Preferences(
            city=req.city.strip().title() or None,
            budget=req.budget,
            minutes=parse_minutes(req.available_time),
            start_time=parse_start_time(req.available_time) or "11:00",
            interests=list(dict.fromkeys(interests)),
        )
        mood = req.mood
        constraint_text = " | ".join(req.constraints)
        for c in req.constraints:
            if not any(has_word(c, w) for w in ["veg", "vegetarian", "vegan", "crowd", "crowded", "quiet", "alcohol", "bar", "bars", "drinks"]):
                unknown.append(c)
                prefs.other_constraints.append(c)

    if any(has_word(mood, w) for w in LOW_ENERGY):
        prefs.energy = "low"
    elif any(has_word(mood, w) for w in HIGH_ENERGY):
        prefs.energy = "high"

    ct = constraint_text.lower()
    prefs.vegetarian = bool(re.search(r"\b(veg|vegetarian|vegan|pure veg)\b", ct)) and not re.search(r"non[- ]?veg", ct)
    prefs.avoid_crowds = bool(re.search(r"crowd|quiet", ct))
    prefs.no_alcohol = bool(re.search(r"no alcohol|no drinks|no bars?|sober", ct))
    prefs.interests = [i for i in prefs.interests if i in INTERESTS]
    return prefs, unknown


def merge(rule_prefs: Preferences, llm_prefs: Preferences, from_form: bool) -> Preferences:
    """Combine rules + LLM safely: the LLM can fill gaps and ADD constraints,
    but it can never remove a constraint the user stated, or change form fields the user filled."""
    merged = rule_prefs.model_copy(deep=True)
    if not (from_form and rule_prefs.city):
        merged.city = rule_prefs.city or llm_prefs.city
    if merged.budget is None:
        merged.budget = llm_prefs.budget
    if merged.minutes is None:
        merged.minutes = llm_prefs.minutes
    if merged.start_time == "11:00" and llm_prefs.start_time:
        merged.start_time = llm_prefs.start_time
    if rule_prefs.energy == "medium":
        merged.energy = llm_prefs.energy
    merged.interests = list(dict.fromkeys(rule_prefs.interests + [i for i in llm_prefs.interests if i in INTERESTS]))
    merged.vegetarian = rule_prefs.vegetarian or llm_prefs.vegetarian
    merged.avoid_crowds = rule_prefs.avoid_crowds or llm_prefs.avoid_crowds
    merged.no_alcohol = rule_prefs.no_alcohol or llm_prefs.no_alcohol
    merged.other_constraints = list(dict.fromkeys(rule_prefs.other_constraints + llm_prefs.other_constraints))[:5]
    return merged
