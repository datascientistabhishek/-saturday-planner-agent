"""Weather tool: Saturday's forecast from Open-Meteo (free, no API key)."""
from datetime import date, timedelta

import httpx
from langchain_core.tools import tool

from app.config import settings
from app.tools.maps import geocode

WEATHER_CODES = {0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "fog",
                 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
                 71: "light snow", 73: "snow", 75: "heavy snow", 80: "rain showers", 81: "rain showers",
                 82: "violent rain showers", 95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail"}


def next_saturday(today: date | None = None) -> date:
    today = today or date.today()
    return today + timedelta(days=(5 - today.weekday()) % 7)


@tool
def get_weather(place: str) -> str:
    """Get Saturday's weather forecast for a place (temperature, rain chance, conditions)."""
    location = geocode(place, prefer_town=True)
    if not location:
        return f"Could not find '{place}' on the map."
    saturday = next_saturday().isoformat()
    try:
        r = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=settings.http_timeout_seconds, params={
            "latitude": location["lat"], "longitude": location["lon"], "timezone": "auto",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            "start_date": saturday, "end_date": saturday,
        })
        r.raise_for_status()
        d = r.json()["daily"]
        sky = WEATHER_CODES.get(d["weather_code"][0], "mixed conditions")
        return (f"Saturday {saturday} in {place}: {sky}, {d['temperature_2m_min'][0]}–{d['temperature_2m_max'][0]} °C, "
                f"{d['precipitation_probability_max'][0]}% chance of rain.")
    except Exception as e:
        return f"Weather unavailable ({type(e).__name__})."
