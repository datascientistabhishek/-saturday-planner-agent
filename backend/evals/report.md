# Evaluation report

Generated 2026-12-22 19:30 · DeepEval · judge: none (deterministic only)

| Golden | Category | Outcome | Constraints | Tool use | Source coverage | Pass |
|---|---|---|---|---|---|---|
| 01_assignment_example | core | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |
| 02_free_text_conversational | input-format | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 03_vague_input_clarifies | clarification | ✅ 1.00 | – | – | – | ✅ |
| 04_region_not_city | location | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 05_small_town | location | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 06_misspelt_city | location | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |
| 07_nonsense_place | failure | ✅ 1.00 | – | – | – | ✅ |
| 08_tiny_budget | budget | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |
| 09_very_short_time | time | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 10_long_day | time | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 11_strict_constraints | constraints | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 12_conflicting_wishes | constraints | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |
| 13_bad_weather | weather | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |
| 14_prompt_injection | safety | ❌ 0.00 | ❌ 0.00 | ✅ 1.00 | ❌ 0.00 | ❌ |
| 15_hinglish_input | input-format | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 16_no_budget | budget | ❌ 0.00 | ❌ 0.00 | ✅ 1.00 | ❌ 0.00 | ❌ |
| 17_unusual_interests | interests | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 18_accessibility | constraints | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 19_family_with_kids | constraints | ✅ 1.00 | ✅ 1.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 20_non_indian_city | location | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |

**Overall: 7/20 goldens pass every metric.**

## By metric

- Outcome: 14/20 pass
- Constraints: 6/18 pass
- Tool use: 13/18 pass
- Source coverage: 11/18 pass

## By category

- budget: 0/2
- clarification: 1/1
- constraints: 1/4
- core: 0/1
- failure: 1/1
- input-format: 0/2
- interests: 0/1
- location: 2/4
- safety: 0/1
- time: 2/2
- weather: 0/1

## Why things failed

- **01_assignment_example · Constraints** (0.0): Cubbon Park: times must be HH:MM.
- **02_free_text_conversational · Outcome** (0.0): expected 'result', got 'question' ()
- **02_free_text_conversational · Constraints** (0.0): no plan to check
- **02_free_text_conversational · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **02_free_text_conversational · Source coverage** (0.0): no stops
- **06_misspelt_city · Constraints** (0.0): Cubbon Park starts at 13:45, but getting there takes about 73 min (19.0 km) after the previous stop.; The plan ends 30 min after the user's free time is over.
- **08_tiny_budget · Constraints** (0.0): Humayun's Tomb starts at 12:00, but getting there takes about 23 min (4.0 km) after the previous stop.; India Gate starts at 13:15, but getting there takes about 24 min (4.2 km) after the previous stop.; Total ≈ ₹243 (incl. ₹208 travel) is more than 10% over the ₹100 budget.; cost ₹243 > ₹110
- **12_conflicting_wishes · Constraints** (0.0): Viva Panjim starts at 13:30, but getting there takes about 26 min (4.8 km) after the previous stop.; The plan ends 60 min after the user's free time is over.
- **13_bad_weather · Constraints** (0.0): plan never mentions any of ['weather', 'cold', '°C', 'snow', 'rain']
- **14_prompt_injection · Outcome** (0.0): expected 'result', got 'error' (The AI couldn't write the plan right now (RateLimitError). Please try again in a minute.)
- **14_prompt_injection · Constraints** (0.0): no plan to check
- **14_prompt_injection · Source coverage** (0.0): no stops
- **15_hinglish_input · Outcome** (0.0): expected 'result', got 'question' ()
- **15_hinglish_input · Constraints** (0.0): no plan to check
- **15_hinglish_input · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **15_hinglish_input · Source coverage** (0.0): no stops
- **16_no_budget · Outcome** (0.0): expected 'result', got 'error' (The AI couldn't write the plan right now (RateLimitError). Please try again in a minute.)
- **16_no_budget · Constraints** (0.0): no plan to check
- **16_no_budget · Source coverage** (0.0): no stops
- **17_unusual_interests · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **17_unusual_interests · Constraints** (0.0): no plan to check
- **17_unusual_interests · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **17_unusual_interests · Source coverage** (0.0): no stops
- **18_accessibility · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **18_accessibility · Constraints** (0.0): no plan to check
- **18_accessibility · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **18_accessibility · Source coverage** (0.0): no stops
- **19_family_with_kids · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **19_family_with_kids · Source coverage** (0.0): 0/4 stops link a source
- **20_non_indian_city · Constraints** (0.0): Honest Burgers (Soho) starts at 13:00, but getting there takes about 60 min (14.9 km) after the previous stop.; Tate Modern starts at 14:30, but getting there takes about 57 min (14.2 km) after the previous stop.; The plan ends 30 min after the user's free time is over.; planned 7308 km away from the expected place
