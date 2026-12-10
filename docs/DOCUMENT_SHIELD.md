# Document Shield: the techniques behind privacy review

**Document Shield** is Electrify Solutions' name for a set of privacy techniques: detect sensitive text locally, replace it with stable placeholders, let the user review what would leave the device, and restore approved placeholders on the device. It's also the name of our separate document app. Lean Desk adapts the workflow for chat, including earlier replies and attachments. You don't need to install the separate app.

Both apps use **Presidio and spaCy**, but Lean Desk does not embed the document app or its entire Python engine. Lean Desk uses a small, isolated Python worker for detection and keeps the conversation workflow in JavaScript. The models, profiles, and rules can differ, so this does not imply identical detection coverage.

Want to try the Python tools yourself? Start with the [standalone Presidio + spaCy lab](PRESIDIO_SPACY_LAB.md). It is not part of Lean Desk's runtime or installer.

## Why Presidio and spaCy work well together

| Tool | Job | Example |
| --- | --- | --- |
| [Presidio Analyzer](https://microsoft.github.io/presidio/analyzer/) | Coordinates detectors and reports each candidate's type, character range, and score. Its recognizers can use a pattern, validation, nearby words, named-entity recognition, or a combination of these. | A phone or payment-card number has enough structure for a pattern and, where appropriate, extra validation. |
| [spaCy named-entity recognition (NER)](https://spacy.io/usage/linguistic-features#named-entities) | Uses a trained language pipeline to propose spans for people, organizations, and other named entities from prose. It is a classifier, not a generative chat model. | In “Avery Quill signed for Cedar Lantern Works LLC,” a language model can spot a person and business even without fields labeled `Name:` or `Company:`. |
| Document Shield application logic | Adds job-specific rules, rejects obvious false positives, resolves overlaps, and gives the user the final review. | `Matter ID: MAT-1302` can be sensitive even if it doesn't look like a person. `Entire Agreement` is a heading, not an organization to mask. |

Pattern matching is often the right tool for something with a known shape. Names in a paragraph don't have a reliable shape, so statistical recognition adds coverage. The two approaches complement each other; neither decides from context alone whether a value is sensitive to *your* business. A confidence score is a signal for sorting and review, not a guarantee that a match is correct or that no values were missed.

## How the separate document app uses them

The Python engine runs Presidio in-process with spaCy as its language layer. Packaged builds are configured to load the English `en_core_web_lg` model from the bundle. The application takes the analyzer's candidates, maps types such as `PHONE_NUMBER` to its own token categories, and combines those candidates with its deterministic and configurable recognizers. It sorts candidates by source position, then confidence and span length for the same start, rejects overlaps, and assigns stable typed placeholders to the accepted findings.

What we changed around that base:

- **Profiles and custom rules.** Personal review avoids many business and prose categories; Business adds organizations; Legal adds more contract context, locations, and dates; Strict gives a broader review. Context-specific recognizers cover items such as legal matter references, account numbers, project codes, and labeled identifiers that a general-purpose NER model is unlikely to classify correctly. A company name may not be PII on its own but can still be confidential in a contract.
- **Better organization and name handling.** The application enables spaCy organization candidates in its Presidio setup and joins separately recognized legal suffixes such as “LLC” when they belong to the adjacent organization. It links repeated whole-value occurrences and uses document-local clues, such as name-like email components, to suggest additional people. Linking is heuristic, not proof that two mentions refer to the same person.
- **Fewer false positives.** It filters common legal headings and structured field labels from person or organization results, rejects certain ID-like candidates with no digits, and prevents name matches from spanning separate document lines. Outside Strict, it also filters standalone single-word Presidio name guesses. Broader rules can catch more sensitive spans but can also mask more ordinary prose.
- **Keep the automatic scan local.** It configures the email recognizer's suffix-list dependency not to refresh over the network and removes the general URL recognizer. In development, if the optional analyzer or model is unavailable, the pattern-based layer can still run; that is reduced coverage, not an equivalent scan.
- **An optional model as a second reviewer.** In the separate document app, a configured local/private inference model can suggest missed spans, span corrections, or same-type links for people to review. Application code validates the proposed text against the document, only corrects offsets when a match is unambiguous, and discards invalid suggestions. The model does not approve a send. If the configured model runs on another machine, the excerpt used for this review can reach that machine.
- **Human review and regression cases.** Reviewers can add a missed finding or change its category before masking. The separate document app has fixtures for names without labels, organization suffixes, legal headings, full-value matching, and round-trip restoration. These catch specific regressions; they are not a benchmark claiming that every kind of PII is detected. The project improves these surrounding rules and checks without claiming to have retrained spaCy.

## What Lean Desk does with that workflow

Lean Desk runs a [local Python worker](../privacy-python/worker.py) using Presidio and spaCy for names, organizations, and selected structured identifiers. The worker does not open a port, and the app disables Python socket connections for the scan. It returns spans to [its JavaScript scanner](../privacy.mjs), which applies the chat's [masking templates](../masking-templates.mjs) and [encrypted conversation identity ledger](../privacy-ledger.mjs). There is no LLM privacy judge in this path. An optional model for *task routing* is a different feature; it does not decide which text is safe to send.

Desktop installers bundle the small English model and the entire scanner. Source users can run `npm run privacy:setup`; the larger English model is optional in source runs. Ordinary on-device chat does not need a detector, but frontier requests and web searches fail closed without it. See [desktop scanner setup](DESKTOP_DISTRIBUTION.md#local-privacy-scanner).

For example, suppose a local assistant reply contains the fictional label `juniperbird-lodestar-817`. That project code has no standard pattern, so even the hybrid scanner may miss it. Add the exact text as an **Always protect** rule in the ledger. On the next frontier turn Lean Desk rescans the earlier reply as well as the new question; the external preview now shows `[CONFIDENTIAL_0001]` in place of the code. If the provider returns the token, Lean Desk can restore the value in the revealed view without the provider receiving the mapping.

The ledger maintains consistent tokens as a conversation grows. The preview lists new or deliberately unmasked findings first; the full outbound input and separate system instructions remain available. You still approve each external send. Receipts fingerprint the text sent and the protected answer. They do not certify perfect detection, verify provider retention practices, or prove that all fields of the HTTP request were identical to the preview. Review the full input for unexpected values, or stay on-device with web tools disabled when the material should never leave your computer.

Because the mapping can restore identities, the outgoing text is better described as **masked or pseudonymized**, not guaranteed anonymous. The mapping is sensitive; don't share it with the protected text. See [Privacy and outbound data](PRIVACY.md) for storage, send boundaries, and CLI and desktop behavior.
