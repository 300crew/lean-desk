"""A standalone Presidio and spaCy demo. Uses only the fictional text below."""

import argparse
from collections import Counter
from importlib.util import find_spec


FIXTURE = (
    "My name is Avery Quinn. My email is avery.quinn@example.com. "
    "The project code is ELS-4821. For ELS-4821, the contact is "
    "avery.quinn@example.com."
)


def apply_masks(text, findings):
    """Select non-overlapping spans and reuse tokens for exact repeated values."""
    selected = []
    for item in sorted(
        findings,
        key=lambda item: (-item.score, -(item.end - item.start), item.start),
    ):
        if not 0 <= item.start < item.end <= len(text):
            raise ValueError("The analyzer returned an invalid text range.")
        if not any(item.start < other.end and item.end > other.start for other in selected):
            selected.append(item)

    tokens = {}
    counts = Counter()
    parts = []
    cursor = 0
    for item in sorted(selected, key=lambda item: item.start):
        value = text[item.start:item.end]
        key = (item.entity_type, value)
        if key not in tokens:
            counts[item.entity_type] += 1
            tokens[key] = f"[{item.entity_type}_{counts[item.entity_type]:04d}]"
        parts.extend((text[cursor:item.start], tokens[key]))
        cursor = item.end
    parts.append(text[cursor:])
    return "".join(parts), counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=("en_core_web_sm", "en_core_web_lg"), default="en_core_web_sm")
    options = parser.parse_args()
    if find_spec(options.model) is None:
        raise SystemExit(
            f"Install the model first: python -m spacy download {options.model}"
        )

    import tldextract

    # Keep the email recognizer from refreshing the public suffix list.
    # This is scoped to the standalone Python process.
    tldextract.extract = tldextract.TLDExtract(cache_dir=None, suffix_list_urls=())

    from presidio_analyzer import AnalyzerEngine, Pattern, PatternRecognizer
    from presidio_analyzer.nlp_engine import NlpEngineProvider

    nlp = NlpEngineProvider(nlp_configuration={
        "nlp_engine_name": "spacy",
        "models": [{"lang_code": "en", "model_name": options.model}],
    }).create_engine()
    analyzer = AnalyzerEngine(nlp_engine=nlp)

    baseline = analyzer.analyze(
        text=FIXTURE, language="en", entities=["PERSON", "EMAIL_ADDRESS"], score_threshold=0.4
    )
    baseline_text, _ = apply_masks(FIXTURE, baseline)
    analyzer.registry.add_recognizer(PatternRecognizer(
        name="Fictional project code",
        supported_entity="PROJECT_CODE",
        patterns=[Pattern(name="ELS plus four digits", regex=r"\bELS-\d{4}\b", score=0.85)],
        context=["project", "code"],
    ))
    results = analyzer.analyze(
        text=FIXTURE, language="en",
        entities=["PERSON", "EMAIL_ADDRESS", "PROJECT_CODE"], score_threshold=0.4,
    )
    masked, counts = apply_masks(FIXTURE, results)
    expected_tokens = {"[PERSON_0001]": 1, "[EMAIL_ADDRESS_0001]": 2, "[PROJECT_CODE_0001]": 2}
    if (
        "ELS-4821" not in baseline_text
        or any(value in masked for value in ("Avery Quinn", "avery.quinn@example.com", "ELS-4821"))
        or any(masked.count(token) != count for token, count in expected_tokens.items())
    ):
        raise SystemExit("Fixture verification failed. No masked output was emitted.")

    print(f"Model: {options.model}. Baseline project-code checks: not covered.")
    print("With a custom recognizer, unique masks:", dict(counts))
    print(masked)


if __name__ == "__main__":
    main()
