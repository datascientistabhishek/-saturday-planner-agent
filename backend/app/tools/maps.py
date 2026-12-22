"""Maps helpers: find coordinates (OpenStreetMap Nominatim, free) and estimate travel between places."""
import math
import threading
import time
from functools import lru_cache

import httpx

from app.config import settings

USER_AGENT = "saturday-planner-agent/2.0 (assignment demo)"
_lock, _last_call = threading.Lock(), [0.0]


def _nominatim(params: dict) -> list:
    """Nominatim allows max 1 request per second, so calls are spaced out."""
    with _lock:
        wait = _last_call[0] + 1.1 - time.time()
        if wait > 0:
            time.sleep(wait)
        _last_call[0] = time.time()
    r = httpx.get("https://nominatim.openstreetmap.org/search", params={"format": "json", "limit": 1, **params},
                  headers={"User-Agent": USER_AGENT}, timeout=settings.http_timeout_seconds)
    r.raise_for_status()
    return r.json()


@lru_cache(maxsize=500)
def geocode(query: str, prefer_town: bool = False) -> dict | None:
    """Returns {"lat", "lon", "name"} or None. Tries India first (our users and ₹ prices), then worldwide."""
    attempts = [{"countrycodes": "in"}, {}]
    if prefer_town:
        attempts = [{"featureType": "settlement", "countrycodes": "in"}] + attempts
    try:
        for extra in attempts:
            hits = _nominatim({"q": query, **extra})
            if hits:
                return {"lat": float(hits[0]["lat"]), "lon": float(hits[0]["lon"]), "name": hits[0]["display_name"]}
    except Exception:
        return None
    return None


def distance_km(a: dict, b: dict) -> float:
    """Straight-line distance (haversine formula)."""
    lat1, lon1, lat2, lon2 = map(math.radians, [a["lat"], a["lon"], b["lat"], b["lon"]])
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def travel(a: dict, b: dict, cheap: bool = False) -> dict:
    """Walk short hops; otherwise auto/cab, or bus/metro when the budget is small (slower but much cheaper).
    Roads are ~40% longer than a straight line; a buffer is added for waiting/parking."""
    km = round(distance_km(a, b) * 1.4, 1)
    if km <= 1.2:
        return {"km": km, "minutes": round(km / 4.5 * 60) + 5, "mode": "walk", "cost": 0}
    if cheap:
        return {"km": km, "minutes": round(km / 15 * 60) + 15, "mode": "bus/metro", "cost": round(10 + 2 * km)}
    return {"km": km, "minutes": round(km / 18 * 60) + 10, "mode": "auto/cab", "cost": round(30 + 18 * km)}
