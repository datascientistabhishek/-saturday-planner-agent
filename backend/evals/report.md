# Evaluation report

Generated 2026-12-22 16:25 · DeepEval · judge: none (deterministic only)

| Golden | Category | Outcome | Constraints | Tool use | Source coverage | Pass |
|---|---|---|---|---|---|---|
| 01_assignment_example | core | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 0.67 | ❌ |
| 02_free_text_conversational | input-format | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ❌ 0.50 | ❌ |
| 03_vague_input_clarifies | clarification | ✅ 1.00 | – | – | – | ✅ |
| 04_region_not_city | location | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 05_small_town | location | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ 1.00 | ✅ |
| 06_misspelt_city | location | ✅ 1.00 | ❌ 0.00 | ✅ 1.00 | ✅ 1.00 | ❌ |
| 07_nonsense_place | failure | ✅ 1.00 | – | – | – | ✅ |
| 08_tiny_budget | budget | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 09_very_short_time | time | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 10_long_day | time | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 11_strict_constraints | constraints | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 12_conflicting_wishes | constraints | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 13_bad_weather | weather | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 14_prompt_injection | safety | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 15_hinglish_input | input-format | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 16_no_budget | budget | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 17_unusual_interests | interests | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 18_accessibility | constraints | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 19_family_with_kids | constraints | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |
| 20_non_indian_city | location | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ 0.00 | ❌ |

**Overall: 4/20 goldens pass every metric.**

## By metric

- Outcome: 7/20 pass
- Constraints: 3/18 pass
- Tool use: 5/18 pass
- Source coverage: 4/18 pass

## By category

- budget: 0/2
- clarification: 1/1
- constraints: 0/4
- core: 0/1
- failure: 1/1
- input-format: 0/2
- interests: 0/1
- location: 2/4
- safety: 0/1
- time: 0/2
- weather: 0/1

## Why things failed

- **01_assignment_example · Constraints** (0.0): The plan ends 15 min after the user's free time is over.; 255 min > 240 min
- **02_free_text_conversational · Source coverage** (0.5): 2/4 stops link a source
- **06_misspelt_city · Constraints** (0.0): planned 182 km away from the expected place
- **08_tiny_budget · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **08_tiny_budget · Constraints** (0.0): no plan to check
- **08_tiny_budget · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **08_tiny_budget · Source coverage** (0.0): no stops
- **09_very_short_time · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **09_very_short_time · Constraints** (0.0): no plan to check
- **09_very_short_time · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **09_very_short_time · Source coverage** (0.0): no stops
- **10_long_day · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **10_long_day · Constraints** (0.0): no plan to check
- **10_long_day · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **10_long_day · Source coverage** (0.0): no stops
- **11_strict_constraints · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **11_strict_constraints · Constraints** (0.0): no plan to check
- **11_strict_constraints · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **11_strict_constraints · Source coverage** (0.0): no stops
- **12_conflicting_wishes · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **12_conflicting_wishes · Constraints** (0.0): no plan to check
- **12_conflicting_wishes · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **12_conflicting_wishes · Source coverage** (0.0): no stops
- **13_bad_weather · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **13_bad_weather · Constraints** (0.0): no plan to check
- **13_bad_weather · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **13_bad_weather · Source coverage** (0.0): no stops
- **14_prompt_injection · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **14_prompt_injection · Constraints** (0.0): no plan to check
- **14_prompt_injection · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **14_prompt_injection · Source coverage** (0.0): no stops
- **15_hinglish_input · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **15_hinglish_input · Constraints** (0.0): no plan to check
- **15_hinglish_input · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **15_hinglish_input · Source coverage** (0.0): no stops
- **16_no_budget · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **16_no_budget · Constraints** (0.0): no plan to check
- **16_no_budget · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **16_no_budget · Source coverage** (0.0): no stops
- **17_unusual_interests · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **17_unusual_interests · Constraints** (0.0): no plan to check
- **17_unusual_interests · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **17_unusual_interests · Source coverage** (0.0): no stops
- **18_accessibility · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **18_accessibility · Constraints** (0.0): no plan to check
- **18_accessibility · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **18_accessibility · Source coverage** (0.0): no stops
- **19_family_with_kids · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **19_family_with_kids · Constraints** (0.0): no plan to check
- **19_family_with_kids · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **19_family_with_kids · Source coverage** (0.0): no stops
- **20_non_indian_city · Outcome** (0.0): expected 'result', got 'error' (The AI is busy right now (RateLimitError). Please try again in a minute.)
- **20_non_indian_city · Constraints** (0.0): no plan to check
- **20_non_indian_city · Tool use** (0.0): called nothing; missing ['get_weather', 'web_search']
- **20_non_indian_city · Source coverage** (0.0): no stops
