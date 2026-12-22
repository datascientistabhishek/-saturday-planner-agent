"""Web search tool for the agent.

Primary: Tavily (search API built for AI agents; free tier 1,000 searches/month, no card).
Backup:  Groq's built-in browser search (works with the Groq key, but uses many tokens).
"""
import httpx
from langchain_core.tools import tool

from app.config import settings


def tavily_search(query: str) -> str:
    r = httpx.post(
        "https://api.tavily.com/search",
        headers={"Authorization": f"Bearer {settings.tavily_api_key}"},
        json={"query": query, "max_results": 5, "search_depth": "basic"},
        timeout=settings.http_timeout_seconds,
    )
    r.raise_for_status()
    results = r.json().get("results", [])
    # Keep results short: this text goes back into the LLM, and free tiers limit tokens per minute.
    return "\n\n".join(f"- {x['title']}\n  {x['url']}\n  {x.get('content', '')[:350]}" for x in results) or "No results."


def groq_browser_search(query: str) -> str:
    r = httpx.post(
        "https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {settings.groq_api_key}"},
        json={
            "model": settings.groq_fast_model,
            "reasoning_effort": "low",
            "tools": [{"type": "browser_search"}],
            "tool_choice": "required",
            "max_tokens": 700,
            "messages": [{"role": "user", "content": f"Search the web and summarise the most useful facts (names, areas, hours, prices, URLs) for: {query}"}],
        },
        timeout=60,
    )
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"][:1500]


@tool
def web_search(query: str) -> str:
    """Search the web for real, current information: places, opening hours, prices, events, reviews.
    Write specific queries, e.g. 'best vegetarian cafes in Leh open in December'."""
    try:
        if settings.tavily_api_key:
            return tavily_search(query)
        return groq_browser_search(query)
    except Exception as e:
        try:  # Tavily failed -> try the Groq backup once
            return groq_browser_search(query) if settings.tavily_api_key else f"Search failed: {type(e).__name__}"
        except Exception as e2:
            return f"Search failed: {type(e2).__name__}"
