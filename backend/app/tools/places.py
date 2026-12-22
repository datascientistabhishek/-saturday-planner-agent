"""Place tools: find the city and nearby places.

Real data comes from OpenStreetMap (free, no API key):
- Nominatim  -> city coordinates
- Overpass   -> parks, museums, cafés, restaurants near the city centre
If OpenStreetMap is slow or down, the tools fall back to curated sample data
(Bangalore, Mumbai, Delhi).
"""
import json
import re
from pathlib import Path

import httpx
from langchain_core.tools import tool

from app.config import settings
from app.tools.planner import distance_km

SAMPLE = json.loads((Path(__file__).parent.parent.parent / "data" / "sample_places.json").read_text())
USER_AGENT = "saturday-planner-agent/1.0 (assignment demo)"
ALIASES = {"bengaluru": "bangalore", "bombay": "mumbai", "new delhi": "delhi"}

# OSM has no prices or crowd info, so each category gets a typical value (shown as an estimate).
CATEGORY_DEFAULTS = {
    #  category      kind        interests                 price  crowd     energy
    "park":       ("activity", ["walks", "nature"],          0,   "medium", "low"),
    "garden":     ("activity", ["walks", "nature"],          0,   "low",    "low"),
    "museum":     ("activity", ["history", "culture"],     100,   "medium", "low"),
    "gallery":    ("activity", ["art", "culture"],          50,   "low",    "low"),
    "arts_centre": ("activity", ["art", "culture", "music"], 100, "low",    "low"),
    "theatre":    ("activity", ["culture", "music"],       400,   "medium", "low"),
    "bookstore":  ("activity", ["books"],                    0,   "low",    "low"),
    "heritage":   ("activity", ["history", "culture"],     100,   "high",   "medium"),
    "bar":        ("activity", ["nightlife", "music"],    1000,   "high",   "high"),
    "restaurant": ("food",     ["food"],                   400,   "medium", "low"),
    "cafe":       ("food",     ["food", "coffee"],         250,   "low",    "low"),
}


def city_key(city: str) -> str:
    key = city.strip().lower()
    return ALIASES.get(key, key)


@tool
def geocode_city(city: str) -> dict:
    """Find a city's coordinates. Returns {name, lat, lon, source} or {error}."""
    key = city_key(city)
    if key in SAMPLE:  # known city: use the same centre as our sample data
        c = SAMPLE[key]
        return {"name": c["name"], "lat": c["lat"], "lon": c["lon"], "source": "sample data"}
    try:
        # Try, in order: a city/town in India (our users, ₹ prices) -> anything named that in India
        # (some towns, e.g. Lonavla, aren't tagged as a settlement) -> a city/town anywhere.
        attempts = [{"featureType": "settlement", "countrycodes": "in"}, {"countrycodes": "in"}, {"featureType": "settlement"}]
        for extra in attempts:
            params = {"q": city, "format": "json", "limit": 1, **extra}
            r = httpx.get("https://nominatim.openstreetmap.org/search", params=params,
                          headers={"User-Agent": USER_AGENT}, timeout=settings.osm_timeout_seconds)
            r.raise_for_status()
            hits = r.json()
            if hits:
                return {"name": city.strip().title(), "lat": float(hits[0]["lat"]), "lon": float(hits[0]["lon"]), "source": "OpenStreetMap"}
        return {"error": f"Could not find '{city}'"}
    except Exception as e:  # network error, timeout, bad response
        return {"error": f"Geocoding failed ({type(e).__name__})"}


def parse_osm_hours(value: str | None) -> tuple[str, str, list[str]] | None:
    """Understands simple OSM hours like 'Mo-Su 09:00-21:00' or '24/7'. Anything else -> None (unknown)."""
    if not value:
        return None
    if value.strip() == "24/7":
        return "00:00", "23:59", []
    m = re.fullmatch(r"\s*(Mo-Su|Mo-Sa|Sa-Su|Sa)\s+(\d\d:\d\d)-(\d\d:\d\d)\s*", value)
    return (m.group(2), m.group(3), []) if m else None


def osm_category(tags: dict) -> str | None:
    amenity, tourism, leisure = tags.get("amenity"), tags.get("tourism"), tags.get("leisure")
    if amenity in ("restaurant", "cafe", "theatre", "arts_centre", "bar", "pub"):
        return {"pub": "bar"}.get(amenity, amenity)
    if tourism in ("museum", "gallery"):
        return tourism
    if leisure in ("park", "garden"):
        return leisure
    if tags.get("shop") == "books":
        return "bookstore"
    if tags.get("historic") in ("monument", "fort", "palace", "castle"):
        return "heritage"
    return None


def osm_to_place(element: dict) -> dict | None:
    tags = element.get("tags", {})
    name, category = tags.get("name:en") or tags.get("name"), osm_category(tags)
    lat = element.get("lat") or element.get("center", {}).get("lat")
    lon = element.get("lon") or element.get("center", {}).get("lon")
    if not name or not category or lat is None:
        return None
    kind, interests, price, crowd, energy = CATEGORY_DEFAULTS[category]
    diet = tags.get("diet:vegetarian")
    veg = "only" if diet == "only" else "yes" if diet == "yes" or category == "cafe" else "unknown"
    hours = parse_osm_hours(tags.get("opening_hours"))
    return {
        "id": f"osm-{element['id']}", "name": name, "category": category, "kind": kind,
        "lat": lat, "lon": lon, "interests": interests, "price": price, "veg": veg if kind == "food" else "n/a",
        "crowd": crowd, "energy": energy, "alcohol": category == "bar",
        "open": hours[0] if hours else None, "close": hours[1] if hours else None, "closed_days": hours[2] if hours else [],
        "note": tags.get("cuisine", "").replace(";", ", ").replace("_", " ") or None, "source": "OpenStreetMap",
    }


def search_osm(lat: float, lon: float, kind: str) -> list[dict]:
    around = f"(around:{4000 if kind == 'food' else 6000},{lat},{lon})"
    if kind == "food":
        body = f'nwr["amenity"~"^(restaurant|cafe)$"]["name"]{around};'
    else:
        body = (f'nwr["leisure"~"^(park|garden)$"]["name"]{around};'
                f'nwr["tourism"~"^(museum|gallery)$"]["name"]{around};'
                f'nwr["amenity"~"^(theatre|arts_centre|bar|pub)$"]["name"]{around};'
                f'nwr["shop"="books"]["name"]{around};')
    query = f"[out:json][timeout:{settings.osm_timeout_seconds}];({body});out center 150;"
    r = httpx.post("https://overpass-api.de/api/interpreter", data={"data": query},
                   headers={"User-Agent": USER_AGENT}, timeout=settings.osm_timeout_seconds + 2)
    r.raise_for_status()
    places = [p for p in (osm_to_place(e) for e in r.json().get("elements", [])) if p]
    return places


def find_places(city: str, lat: float, lon: float, kind: str) -> dict:
    """Shared logic for the two search tools: OpenStreetMap first, sample data as fallback."""
    sample = [p for p in SAMPLE.get(city_key(city), {}).get("places", []) if p["kind"] == kind]
    reason = "sample-data mode"
    if settings.places_source == "osm":
        try:
            places = search_osm(lat, lon, kind)
            if len(places) >= 3:
                return {"places": places, "source": "OpenStreetMap"}
            reason = f"OpenStreetMap returned only {len(places)}"
        except Exception as e:
            reason = f"OpenStreetMap unavailable: {type(e).__name__}"
    if sample:
        return {"places": sample, "source": f"sample data ({reason})"}
    ai_places, centre = ai_suggested_places(city, lat, lon, kind)
    if ai_places:
        return {"places": ai_places, "source": f"AI-suggested, verify before going ({reason})", "centre": centre}
    return {"places": [], "source": f"none ({reason})"}


def ai_suggested_places(city: str, lat: float, lon: float, kind: str) -> tuple[list[dict], dict | None]:
    """Last-resort source: places suggested by the LLM, converted to our place format.
    Returns (places, centre). Anything implausible (too far away, odd price) is dropped."""
    from app.llm import suggest_places  # imported here to keep the tools independent of the LLM module

    try:  # the Groq client already retries rate limits (429) after the wait Groq asks for
        suggestions = suggest_places(city.strip().lower()).places
    except Exception:
        return [], None
    if not suggestions:
        return [], None
    # For a region (e.g. "Ladakh") the map point is the middle of the region, but the places are in a
    # town (Leh). So we plan around the middle of the suggested places (median), if it is within 150 km.
    median = {"lat": sorted(s.lat for s in suggestions)[len(suggestions) // 2],
              "lon": sorted(s.lon for s in suggestions)[len(suggestions) // 2]}
    centre = median if distance_km({"lat": lat, "lon": lon}, median) <= 150 else {"lat": lat, "lon": lon}
    places = []
    for i, s in enumerate(suggestions):
        default_kind, interests, _, _, energy = CATEGORY_DEFAULTS[s.category]
        if default_kind != kind or not (0 <= s.price <= 5000):
            continue
        if distance_km(centre, {"lat": s.lat, "lon": s.lon}) > 20:  # wrong or invented coordinates
            continue
        places.append({
            "id": f"ai-{kind}-{i}", "name": s.name, "category": s.category, "kind": kind,
            "lat": s.lat, "lon": s.lon, "interests": interests, "price": s.price,
            "veg": s.veg if kind == "food" else "n/a", "crowd": s.crowd, "energy": energy, "alcohol": False,
            "open": None, "close": None, "closed_days": [], "note": s.note[:100], "source": "AI-suggested",
        })
    return places, centre


@tool
def search_activities(city: str, lat: float, lon: float) -> dict:
    """Find things to do (parks, museums, galleries, music venues, bookstores) near a city centre."""
    return find_places(city, lat, lon, "activity")


@tool
def search_food(city: str, lat: float, lon: float) -> dict:
    """Find restaurants and cafés near a city centre."""
    return find_places(city, lat, lon, "food")
