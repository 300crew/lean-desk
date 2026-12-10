# Try Presidio and spaCy on your own machine

This optional Python lab shows two of the tools used for **Document Shield**, the name we give to the techniques for finding sensitive information, masking it, and reviewing the result. Lean Desk also uses those packages in a separate local worker; this lab does not modify or run that worker. To set up Lean Desk itself, use [the normal setup](../README.md#start-here). Use this lab if you want to build or evaluate a Python detector of your own.

[Presidio Analyzer](https://presidio.dataprivacystack.org/analyzer/) runs recognizers and returns entity types, character ranges, and scores. [spaCy's English model](https://spacy.io/models/en#en_core_web_sm) contributes language-based matches, such as a person's name in a sentence. A [custom Presidio recognizer](https://presidio.dataprivacystack.org/analyzer/adding_recognizers/) covers a business-specific value that neither knows about by default.

## Install and run

Install **Python 3.11**, then open a terminal in the Lean Desk checkout. Create a separate virtual environment for the lab. The install commands download packages and a model; the demo itself makes no model API call and never needs a key.

macOS or Linux:

```sh
python3.11 -m venv .venv-pii
.venv-pii/bin/python -m pip install -r examples/pii-lab/requirements.txt
.venv-pii/bin/python -m spacy download en_core_web_sm
.venv-pii/bin/python examples/pii-lab/demo.py
```

Windows PowerShell:

```powershell
py -3.11 -m venv .venv-pii
.\.venv-pii\Scripts\python.exe -m pip install -r examples/pii-lab/requirements.txt
.\.venv-pii\Scripts\python.exe -m spacy download en_core_web_sm
.\.venv-pii\Scripts\python.exe examples/pii-lab/demo.py
```

If Python cannot find the model, rerun the install and the script with the same virtual environment's interpreter. The demo explicitly loads the small English model. To compare with the larger English model used by the standalone Document Shield app, install `en_core_web_lg` using `-m spacy download en_core_web_lg` and rerun the lab with `--model en_core_web_lg`. A larger model is not automatically better on your documents.

## What you should see

The [demo](../examples/pii-lab/demo.py) starts with fictional prose. In the first pass, the name and email are in scope but the project-code format is not. In the second pass it registers a regex for the sample format `ELS-4821`, asks the analyzer to look for that category, and copies the original text between masked spans. Repeated emails and project codes reuse their tokens.

```text
My name is [PERSON_0001]. My email is [EMAIL_ADDRESS_0001]. The project code is [PROJECT_CODE_0001]. For [PROJECT_CODE_0001], the contact is [EMAIL_ADDRESS_0001].
```

The script accepts no document input. It checks that the expected fictional values disappear, prints only the masked fixture and counts, and saves no identity mapping. It uses packaged suffix-list data instead of asking the email recognizer to refresh it over the network. This is a detector exercise, not a general-purpose redactor, privacy certification, or authorization to share the result externally.

One useful gotcha from testing: the small model labeled the fictional name `Morgan Ellis` as an organization in a similar sentence, so a scan limited to `PERSON` missed it. Lowering a confidence threshold won't fix a wrong label. This is why the next step is testing on varied examples, adding rules for known values, and keeping a manual review step.

## Where to go next

1. **Add one rule of your own.** Make a copy of the demo outside the app runtime, change the project-code pattern, and add two fictional examples: a code that must be masked and similar-looking text that must not. Tighten the prefix, boundary, or context words if you get false positives; don't just lower the threshold across all categories.
2. **Compare before integrating.** Test unlabeled names, organizations, names in headers, line breaks, repeated identifiers, and misses. Review false negatives and false positives by category. Presidio scores help prioritize review; they are not guarantees. The demo uses the analyzer's ranges and a small custom replacement pass. If you need stock replace, remove, or redact operations, see [Presidio Anonymizer](https://presidio.dataprivacystack.org/anonymizer/).
3. **Keep a future integration local and optional.** Start with an isolated detector that returns candidate types and offsets, not logs of raw values. If a future app calls it from JavaScript, translate Python character offsets to JavaScript UTF-16 indices or verify spans with Unicode fixtures before replacing anything. Preserve manual corrections, full outbound review, and explicit approval. Do not silently fall back to a cloud detector if the local model is unavailable.

If you want an AI coding assistant to walk you through it, paste:

> Run the optional Presidio + spaCy lab in a separate Python 3.11 environment. Keep Lean Desk's runtime unchanged. Use only fictional input. Show how the name and email are detected, add one custom project-code pattern, and verify which values are masked or missed before suggesting changes.
