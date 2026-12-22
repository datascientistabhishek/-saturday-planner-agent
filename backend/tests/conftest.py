"""Test setup: no real LLM, no network, a temporary SQLite database."""
import os
import tempfile

os.environ["GROQ_API_KEY"] = ""          # rule-based mode unless a test fakes the LLM
os.environ["PLACES_SOURCE"] = "sample"   # no OpenStreetMap calls in tests
os.environ["DATABASE_URL"] = ""
os.environ["SQLITE_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")

import pytest  # noqa: E402

EXAMPLE = {
    "city": "Bangalore",
    "budget": 2000,
    "available_time": "4 hours",
    "mood": "tired but wants to do something fun",
    "interests": ["food", "music", "walks"],
    "constraints": ["vegetarian", "avoid crowded places"],
}


@pytest.fixture
def example():
    return dict(EXAMPLE)
