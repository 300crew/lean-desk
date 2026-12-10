"""Local analysis subprocess. Stdin: one JSON request. Stdout: ranges only."""

import json
import re
import sys
from importlib.util import find_spec


TYPE_MAP = {
    "PERSON": "PERSON",
    "ORGANIZATION": "COMPANY",
    "EMAIL_ADDRESS": "EMAIL",
    "PHONE_NUMBER": "PHONE",
    "US_SSN": "SSN",
    "CREDIT_CARD": "PAYMENT_CARD",
    "US_BANK_NUMBER": "BANK_ACCOUNT",
    "IBAN_CODE": "BANK_ACCOUNT",
    "US_DRIVER_LICENSE": "DRIVER_LICENSE",
    "US_PASSPORT": "PASSPORT",
    "IP_ADDRESS": "IP_ADDRESS",
}
IDENTIFIER_TYPES = {"SSN", "PAYMENT_CARD", "BANK_ACCOUNT", "DRIVER_LICENSE", "PASSPORT"}
FIELD_LABELS = {"client", "company", "customer", "contractor", "seller", "buyer", "employee",
                "signatory", "provider", "vendor", "entire agreement", "terms and conditions",
                "limitation of liability", "master services agreement", "security obligations"}
COMPANY_SUFFIX = re.compile(
    r",?[ \t]+(?:LLC|L\.L\.C\.?|LLP|L\.L\.P\.?|Inc|Corp|Ltd)\b",
    re.IGNORECASE,
)


def deny_network(event, _args):
    if event in {"socket.connect", "socket.getaddrinfo", "socket.sendto"}:
        raise RuntimeError("Network is disabled in the local privacy scanner")


def windows(text, size=16_000, overlap=320):
    left = 0
    while left < len(text):
        right = min(left + size, len(text))
        yield left, right
        if right == len(text):
            break
        left = right - overlap


def scan(text, model):
    if model not in {"en_core_web_sm", "en_core_web_lg"} or find_spec(model) is None:
        raise RuntimeError("The selected model is not installed")
    sys.addaudithook(deny_network)
    import tldextract

    # No HTTP refresh of the email recognizer's public suffix list.
    tldextract.extract = tldextract.TLDExtract(cache_dir=None, suffix_list_urls=())
    from presidio_analyzer import AnalyzerEngine
    from presidio_analyzer.nlp_engine import NlpEngineProvider

    nlp = NlpEngineProvider(nlp_configuration={
        "nlp_engine_name": "spacy",
        "models": [{"lang_code": "en", "model_name": model}],
    }).create_engine()
    analyzer = AnalyzerEngine(nlp_engine=nlp)
    nlp.ner_model_configuration.labels_to_ignore = [
        label for label in nlp.ner_model_configuration.labels_to_ignore
        if label not in {"ORGANIZATION", "ORG"}
    ]
    for recognizer in analyzer.registry.recognizers:
        if recognizer.name == "SpacyRecognizer" and "ORGANIZATION" not in recognizer.supported_entities:
            recognizer.supported_entities.append("ORGANIZATION")
    analyzer.registry.remove_recognizer("UrlRecognizer")

    # Presidio uses Python character indices. JS string slices use UTF-16 offsets.
    offsets = [0]
    for char in text:
        offsets.append(offsets[-1] + (2 if ord(char) > 0xFFFF else 1))
    spans = {}
    entities = sorted(set(analyzer.get_supported_entities(language="en")) & TYPE_MAP.keys())
    if not {"PERSON", "ORGANIZATION", "EMAIL_ADDRESS"}.issubset(entities):
        raise RuntimeError("Expected recognizers are missing")
    for left, right in windows(text):
        for result in analyzer.analyze(text=text[left:right], language="en",
                                       entities=entities, score_threshold=0.45):
            start, end = left + result.start, left + result.end
            if (left and start == left) or (right < len(text) and end == right):
                continue  # the overlapping window has the complete boundary
            kind = TYPE_MAP[result.entity_type]
            if kind == "COMPANY":
                suffix = COMPANY_SUFFIX.match(text, end, right)
                if suffix:
                    end = suffix.end()
            value = text[start:end]
            if kind in {"PERSON", "COMPANY"} and (
                "\n" in value or value.strip().casefold() in FIELD_LABELS
            ):
                continue
            if kind in IDENTIFIER_TYPES and not any(char.isdigit() for char in value):
                continue
            key = (offsets[start], offsets[end], kind)
            spans[key] = max(spans.get(key, 0), float(result.score))
    return [{"start": start, "end": end, "type": kind, "confidence": score}
            for (start, end, kind), score in spans.items()]


if __name__ == "__main__":
    try:
        payload = json.loads(sys.stdin.buffer.read(4_000_001))
        text = payload.get("text")
        if not isinstance(text, str) or len(text) > 500_000:
            raise ValueError("Invalid scan length")
        print(json.dumps(scan(text, sys.argv[1]), allow_nan=False))
    except Exception:
        # An error is not equivalent to an empty list of findings. Never emit input or traces.
        sys.exit(1)
