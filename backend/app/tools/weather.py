"""Weather tool: Saturday's forecast from Open-Meteo (free, no API key)."""
import time
from datetime import date, timedelta

import httpx
from langchain_core.tools import tool

from app.config import settings
from app.tools.maps import geocode

WEATHER_CODES = {0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "fog",
                 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
                 71: "light snow", 73: "snow", 75: "heavy snow", 80: "rain showers", 81: "rain showers",
                 82: "violent rain showers", 95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail"}
_cache: dict[tuple[str, str], str] = {}  # (place, saturday) -> forecast text; only successful answers are kept


def next_saturday(today: date | None = None) -> date:
    today = today or date.today()
    return today + timedelta(days=(5 - today.weekday()) % 7)


def fetch_forecast(location: dict, saturday: str) -> dict:
    r = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=settings.http_timeout_seconds, params={
        "latitude": location["lat"], "longitude": location["lon"], "timezone": "auto",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "start_date": saturday, "end_date": saturday,
    })
    r.raise_for_status()
    return r.json()["daily"]


@tool
def get_weather(place: str) -> str:
    """Get Saturday's weather forecast for a place (temperature, rain chance, conditions)."""
    saturday = next_saturday().isoformat()
    key = (place.strip().lower(), saturday)
    if key in _cache:
        return _cache[key]
    location = geocode(place, prefer_town=True)
    if not location:
        return f"Could not find '{place}' on the map."
    error = None
    for _attempt in range(2):  # shared cloud IPs sometimes get a 429: wait briefly and retry once
        try:
            d = fetch_forecast(location, saturday)
            sky = WEATHER_CODES.get(d["weather_code"][0], "mixed conditions")
            _cache[key] = (f"Saturday {saturday} in {place}: {sky}, {d['temperature_2m_min'][0]}–{d['temperature_2m_max'][0]} °C, "
                           f"{d['precipitation_probability_max'][0]}% chance of rain.")
            return _cache[key]
        except Exception as e:
            error = e
            time.sleep(2)
    return f"Weather unavailable ({type(error).__name__})."
