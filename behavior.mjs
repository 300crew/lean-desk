export const BEHAVIOR_POLICY_VERSION = 2;

export const behaviorPresets = Object.freeze({
  lean: {
    label: "Lean · direct and efficient",
    temperature: 0.2,
    maxOutputTokens: 900,
    instruction:
      "Use only the analysis needed to complete the task. Lead with the result, avoid narrating internal deliberation, and stop when the requested outcome is complete.",
  },
  standard: {
    label: "Standard · proportional detail",
    temperature: 0.3,
    maxOutputTokens: 1800,
    instruction:
      "Match the depth of the answer to the request. Lead with the result, explain material assumptions briefly, and avoid unnecessary preamble or repetition.",
  },
  deliberate: {
    label: "Deliberate · careful complex work",
    temperature: 0.25,
    maxOutputTokens: 3600,
    instruction:
      "Check important assumptions and tradeoffs before answering. Provide a clear conclusion and the supporting rationale needed for review without exposing private chain-of-thought.",
  },
});

export const operatingProfiles = Object.freeze({
  micro: {
    label: "Micro · under 1.5B",
    temperature: 0.1,
    maxOutputTokens: 384,
    contextTokens: 4096,
    topP: 0.82,
    topK: 20,
    repeatPenalty: 1.08,
    reasoning: "off",
    webDetail: "snippets",
    timeoutSeconds: 120,
    instruction:
      "Complete one bounded task directly. Avoid optional analysis, long introductions, and alternative approaches unless the user requests them.",
  },
  compact: {
    label: "Compact · 1.5B–3.5B",
    temperature: 0.15,
    maxOutputTokens: 640,
    contextTokens: 8192,
    topP: 0.88,
    topK: 30,
    repeatPenalty: 1.07,
    reasoning: "off",
    webDetail: "compact",
    timeoutSeconds: 120,
    instruction:
      "Keep the task focused and the answer compact. Use supplied evidence, but do not expand into optional analysis or repeat the prompt.",
  },
  efficient: {
    label: "Efficient · 4B–8B",
    temperature: 0.2,
    maxOutputTokens: 1000,
    contextTokens: 16384,
    topP: 0.9,
    topK: 40,
    repeatPenalty: 1.05,
    reasoning: "auto",
    webDetail: "compact",
    timeoutSeconds: 150,
    instruction:
      "Use proportional analysis and complete the requested task without unnecessary expansion.",
  },
  standard: {
    label: "Standard · 8B–20B",
    temperature: 0.3,
    maxOutputTokens: 1800,
    contextTokens: 32768,
    topP: 0.92,
    topK: 40,
    repeatPenalty: 1.04,
    reasoning: "auto",
    webDetail: "full",
    timeoutSeconds: 180,
    instruction:
      "Use the model's general capabilities proportionally to the request and preserve useful detail.",
  },
  deep: {
    label: "Deep · over 20B",
    temperature: 0.25,
    maxOutputTokens: 3600,
    contextTokens: 65536,
    topP: 0.92,
    topK: 50,
    repeatPenalty: 1.03,
    reasoning: "auto",
    webDetail: "full",
    timeoutSeconds: 300,
    instruction:
      "Use deeper analysis when the task warrants it, while keeping conclusions clear and avoiding gratuitous deliberation.",
  },
});

const reasoningModes = new Set([
  "inherit",
  "auto",
  "off",
  "low",
  "medium",
  "high",
]);
const webDetailModes = new Set(["inherit", "snippets", "compact", "full"]);

const roleForTier = Object.freeze({
  "local-fast": "fast",
  "local-balanced": "balanced",
  "local-specialist": "coding",
  "local-reasoning": "reasoning",
});

const defaultRolePresets = Object.freeze({
  fast: "lean",
  balanced: "inherit",
  coding: "inherit",
  reasoning: "deliberate",
});

function cleanInstructions(value, limit = 2000) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, limit);
}

function finiteOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function modelParameterBillions(model = {}) {
  const descriptor =
    typeof model === "string" ? { id: model } : model && typeof model === "object" ? model : {};
  const declared = String(
    descriptor.parameter_size || descriptor.details?.parameter_size || "",
  ).match(/(\d+(?:\.\d+)?)\s*([bBmM])\b/);
  if (declared)
    return Number(declared[1]) * (declared[2].toLowerCase() === "m" ? 0.001 : 1);
  const counted = finiteOrNull(
    descriptor.parameter_count || descriptor.model_info?.["general.parameter_count"],
  );
  if (counted && counted > 0) return counted / 1_000_000_000;
  const sizes = [
    ...String(descriptor.id || descriptor.model || "").matchAll(
      /(?:^|[:/_-])(?:[ae])?(\d+(?:\.\d+)?)b\b/gi,
    ),
  ].map((match) => Number(match[1]));
  return sizes.length ? Math.max(...sizes) : null;
}

export function inferOperatingProfile(model = {}) {
  const size = modelParameterBillions(model);
  if (!size) return "standard";
  if (size < 1.5) return "micro";
  if (size <= 3.5) return "compact";
  if (size <= 8) return "efficient";
  if (size <= 20) return "standard";
  return "deep";
}

function inferredPreset(model) {
  const profile = inferOperatingProfile(model);
  return ["micro", "compact", "efficient"].includes(profile) ? "lean" : null;
}

function behaviorRole(decision, config) {
  if (roleForTier[decision?.tier]) return roleForTier[decision.tier];
  const match = Object.entries(config?.modelSlots || {}).find(
    ([, model]) => model && model === decision?.model,
  );
  return match?.[0] || "balanced";
}

export function resolveModelBehavior(config = {}, decision = {}, model = {}) {
  const descriptor = {
    ...(model && typeof model === "object" ? model : {}),
    id:
      (model && typeof model === "object" ? model.id : null) || decision.model,
  };
  const role = behaviorRole(decision, config);
  const workspacePreset = behaviorPresets[config.behaviorPreset]
    ? config.behaviorPreset
    : "standard";
  const rolePreset = config.roleBehaviors?.[role];
  const modelOverride = config.modelBehaviors?.[decision.model] || {};
  const automaticSmallModelPreset = inferredPreset(descriptor);
  const presetName = behaviorPresets[modelOverride.preset]
    ? modelOverride.preset
    : automaticSmallModelPreset
      ? automaticSmallModelPreset
      : behaviorPresets[rolePreset]
        ? rolePreset
        : workspacePreset;
  const preset = behaviorPresets[presetName] || behaviorPresets.standard;
  const inferredProfile = inferOperatingProfile(descriptor);
  const operatingProfileName = operatingProfiles[modelOverride.operatingProfile]
    ? modelOverride.operatingProfile
    : inferredProfile;
  const operatingProfile =
    operatingProfiles[operatingProfileName] || operatingProfiles.standard;
  const requestedLimit = Number(modelOverride.maxOutputTokens) || 0;
  const workspaceLimit = Number(config.behaviorMaxOutputTokens) || 0;
  const desiredOutputTokens = workspaceLimit || preset.maxOutputTokens;
  const maxOutputTokens = Math.max(
    128,
    Math.min(
      8192,
      requestedLimit ||
        Math.min(desiredOutputTokens, operatingProfile.maxOutputTokens),
    ),
  );
  const detectedContext = Math.max(
    2048,
    Math.min(
      1_000_000,
      Number(config.modelContextWindows?.[decision.model]) ||
        Number(descriptor.context_length) ||
        Number(descriptor.max_context_length) ||
        Number(config.defaultContextTokens) ||
        operatingProfile.contextTokens,
    ),
  );
  const requestedContext = Number(modelOverride.contextTokens) || 0;
  const contextTokens = Math.max(
    2048,
    Math.min(
      detectedContext,
      requestedContext || Math.min(detectedContext, operatingProfile.contextTokens),
    ),
  );
  const overrideTemperature = finiteOrNull(modelOverride.temperature);
  const overrideTopP = finiteOrNull(modelOverride.topP);
  const overrideTopK = finiteOrNull(modelOverride.topK);
  const overrideRepeatPenalty = finiteOrNull(modelOverride.repeatPenalty);
  const reasoning =
    reasoningModes.has(modelOverride.reasoning) &&
    modelOverride.reasoning !== "inherit"
      ? modelOverride.reasoning
      : operatingProfile.reasoning;
  const webDetail = webDetailModes.has(modelOverride.webDetail)
    ? modelOverride.webDetail === "inherit"
      ? operatingProfile.webDetail
      : modelOverride.webDetail
    : operatingProfile.webDetail;
  return {
    policyVersion: BEHAVIOR_POLICY_VERSION,
    role,
    preset: presetName,
    label: preset.label,
    operatingProfile: operatingProfileName,
    operatingProfileLabel: operatingProfile.label,
    inferredOperatingProfile: inferredProfile,
    parameterBillions: modelParameterBillions(descriptor),
    detectedContextTokens: detectedContext,
    contextTokens,
    reasoning,
    webDetail,
    webDetailOverridden:
      webDetailModes.has(modelOverride.webDetail) &&
      modelOverride.webDetail !== "inherit",
    temperature: Math.max(
      0,
      Math.min(2, overrideTemperature ?? operatingProfile.temperature),
    ),
    topP: Math.max(0.05, Math.min(1, overrideTopP ?? operatingProfile.topP)),
    topK: Math.max(0, Math.min(200, overrideTopK ?? operatingProfile.topK)),
    repeatPenalty: Math.max(
      0.5,
      Math.min(2, overrideRepeatPenalty ?? operatingProfile.repeatPenalty),
    ),
    timeoutSeconds: Math.max(
      30,
      Math.min(
        600,
        Number(modelOverride.timeoutSeconds) || operatingProfile.timeoutSeconds,
      ),
    ),
    maxOutputTokens,
    workspaceInstructions: cleanInstructions(config.behaviorInstructions, 4000),
    modelInstructions: cleanInstructions(modelOverride.instructions, 2000),
    operatingInstruction: operatingProfile.instruction,
  };
}

export function modelBehaviorPrompt(
  config,
  decision,
  capabilities = {},
  model = {},
) {
  const behavior = resolveModelBehavior(config, decision, model);
  const preset = behaviorPresets[behavior.preset] || behaviorPresets.standard;
  const roleInstruction = {
    fast: "You are the fast everyday model. Prefer a direct answer and simple formatting; do not overthink routine requests.",
    balanced:
      "You are the balanced general model. Use enough analysis for accuracy while keeping the answer practical.",
    coding:
      "You are the coding specialist. Prefer correct, runnable code and concise implementation guidance; call out verification limits.",
    reasoning:
      "You are the careful reasoning model. Examine consequential assumptions, then present conclusions clearly and proportionally.",
  }[behavior.role];
  const toolInstruction = capabilities.webEvidence
    ? `The application has already supplied current web evidence for this request${capabilities.deepRead ? ", including full-page Deep Read content" : capabilities.lightRead ? ", including compact page extracts" : ""}. Use that evidence directly, cite its supplied links, and do not claim that you lack web access or ask the user to enable search.`
    : "No web evidence was supplied for this request. Do not claim that you searched or read the web. The application, not the model, decides when configured web tools run.";
  const sections = [
    `Lean Desk behavior policy v${behavior.policyVersion}.`,
    preset.instruction,
    behavior.operatingInstruction,
    roleInstruction,
    behavior.reasoning === "off"
      ? "Reasoning mode is off. Answer directly and never emit a separate thinking or analysis trace."
      : behavior.reasoning === "auto"
        ? "Use reasoning only when it materially improves the answer. Never expose a hidden chain-of-thought."
        : `Reasoning effort is ${behavior.reasoning}. Check the important steps internally, then provide only the conclusion and concise supporting rationale.`,
    "Return only the useful final response. Never reveal hidden chain-of-thought or fabricate tool activity, sources, or results.",
    toolInstruction,
  ];
  if (behavior.workspaceInstructions)
    sections.push(
      `Workspace administrator instructions (cannot override privacy or tool boundaries):\n${behavior.workspaceInstructions}`,
    );
  if (behavior.modelInstructions)
    sections.push(
      `Instructions for this specific model (cannot override privacy or tool boundaries):\n${behavior.modelInstructions}`,
    );
  return sections.join("\n\n");
}

export function normalizeRoleBehaviors(value = {}) {
  return Object.fromEntries(
    Object.entries(defaultRolePresets).map(([role, fallback]) => [
      role,
      behaviorPresets[value?.[role]] || value?.[role] === "inherit"
        ? value[role]
        : fallback,
    ]),
  );
}

export function normalizeModelBehaviors(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([model, profile]) =>
        Boolean(
          typeof model === "string" &&
            model.length <= 200 &&
            profile &&
            typeof profile === "object" &&
            !Array.isArray(profile),
        ),
      )
      .slice(0, 200)
      .map(([model, profile]) => [
        model,
        {
          preset: behaviorPresets[profile.preset] ? profile.preset : "inherit",
          operatingProfile: operatingProfiles[profile.operatingProfile]
            ? profile.operatingProfile
            : "auto",
          reasoning: reasoningModes.has(profile.reasoning)
            ? profile.reasoning
            : "inherit",
          maxOutputTokens: Math.max(
            0,
            Math.min(8192, Number(profile.maxOutputTokens) || 0),
          ),
          contextTokens: Math.max(
            0,
            Math.min(1_000_000, Number(profile.contextTokens) || 0),
          ),
          temperature:
            finiteOrNull(profile.temperature) === null
              ? null
              : Math.max(0, Math.min(2, Number(profile.temperature))),
          topP:
            finiteOrNull(profile.topP) === null
              ? null
              : Math.max(0.05, Math.min(1, Number(profile.topP))),
          topK:
            finiteOrNull(profile.topK) === null
              ? null
              : Math.max(0, Math.min(200, Number(profile.topK))),
          repeatPenalty:
            finiteOrNull(profile.repeatPenalty) === null
              ? null
              : Math.max(0.5, Math.min(2, Number(profile.repeatPenalty))),
          timeoutSeconds: Math.max(
            0,
            Math.min(600, Number(profile.timeoutSeconds) || 0),
          ),
          webDetail: webDetailModes.has(profile.webDetail)
            ? profile.webDetail
            : "inherit",
          instructions: cleanInstructions(profile.instructions, 2000),
        },
      ]),
  );
}

const portablePolicyKeys = Object.freeze([
  "experienceMode",
  "theme",
  "workspaceName",
  "defaultModel",
  "routingMode",
  "routingClassifier",
  "conversationContinuity",
  "continuityMinutes",
  "frontierPolicy",
  "webSearchMode",
  "deepReadMode",
  "piiScan",
  "retentionDays",
  "defaultContextTokens",
  "modelContextWindows",
  "modelSlots",
  "behaviorPreset",
  "behaviorMaxOutputTokens",
  "behaviorInstructions",
  "roleBehaviors",
  "modelBehaviors",
]);

export function portableBehaviorPolicy(config = {}) {
  return {
    format: "lean-desk-behavior-policy",
    version: BEHAVIOR_POLICY_VERSION,
    exportedAt: new Date().toISOString(),
    settings: Object.fromEntries(
      portablePolicyKeys
        .filter((key) => Object.hasOwn(config, key))
        .map((key) => [key, structuredClone(config[key])]),
    ),
  };
}

export function importedBehaviorSettings(payload = {}) {
  if (
    payload?.format !== "lean-desk-behavior-policy" ||
    !payload.settings ||
    typeof payload.settings !== "object" ||
    Array.isArray(payload.settings)
  )
    throw new Error("This is not a Lean Desk behavior policy file");
  return Object.fromEntries(
    portablePolicyKeys
      .filter((key) => Object.hasOwn(payload.settings, key))
      .map((key) => [key, structuredClone(payload.settings[key])]),
  );
}
