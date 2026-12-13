# PRODUCT.md

## 1. Product Summary

This product is a language-learning system centered on real spoken communication with an AI tutor.

The learner completes realistic speaking tasks in a target language (L2), such as ordering food, describing a picture, or explaining symptoms to a doctor. The system captures evidence from the conversation, identifies a small number of useful language weaknesses or vocabulary gaps, teaches those items after the task, and deliberately brings them back in later practice.

The core learning loop is:

**Task → Speak → Get help if needed → Complete task → Evaluate → Learn → Retrieve → Review → Reuse**

The product must exist on both web and mobile. Core learning behavior must therefore live in shared backend services and APIs rather than being implemented independently in each client.

---

## 2. Product Thesis

The product should help learners turn real spoken communication into durable language knowledge.

The primary hypothesis is:

> Personalized learning items extracted from the learner's own conversations, followed by retrieval and later reuse, will produce better retention and speaking ability than conversation practice alone.

The product should optimize for actual language learning and transfer, not only session length or engagement.

---

## 3. Initial Target User

The MVP is intended for adult language learners who:

- already know at least some of the target language;
- want to become more comfortable speaking;
- benefit from low-pressure, private conversation practice;
- want correction and explanation without having every mistake interrupt the conversation;
- are willing to review a small number of personalized learning items after speaking.

The initial product does not require formal CEFR placement.

The learner profile should contain at minimum:

- primary language (L1);
- target language (L2);
- approximate proficiency;
- preferred tutor speech speed;
- optional correction preferences.

---

## 4. Product Principles

### 4.1 Communication first during speaking

During a task, the tutor should prioritize communication and task completion over constant correction.

The tutor should:

- tolerate hesitation and imperfect grammar;
- avoid interrupting non-blocking errors;
- keep responses relatively concise;
- avoid finishing the learner's sentences too quickly;
- allow brief use of L1 when the learner needs help;
- provide the smallest useful hint and then return to L2.

### 4.2 Evaluation after the task

Most correction should happen after the speaking task.

The learner should not leave a session with an exhaustive list of mistakes. The system should select a small number of high-value learning points.

For the MVP, the default target is approximately **2–4 learning priorities per completed task**.

### 4.3 Retrieval, not explanation alone

A learning point is not complete when it has merely been explained.

The learner should:

1. see or hear the explanation;
2. retrieve the corrected word, form, or structure;
3. produce it in a new example;
4. encounter it again in future review;
5. eventually reuse it during another conversation.

### 4.4 Evidence over model opinion

The system must distinguish between:

- what the learner actually said;
- what a transcript says the learner said;
- what the post-session evaluator proposes may be an error;
- what the evaluator ultimately accepts as a learning observation.

AI-generated judgments must remain traceable to source evidence.

### 4.5 Communicative success and linguistic accuracy are separate

A learner may successfully complete a real-world task while making grammatical mistakes.

Task completion must therefore be evaluated separately from language accuracy.

---

## 5. MVP Learning Loop

### 5.1 Before the task

The learner selects or is assigned a task.

A task contains:

- task type;
- scenario;
- learner role;
- tutor role;
- learner objective;
- approximate difficulty;
- completion criteria;
- optional target vocabulary or grammar;
- optional supporting asset such as an image.

Each completion goal can be marked required or optional. Only required goals
determine whether the task is completed; optional goals provide extra practice.

The learner sees a short description of what they are trying to accomplish.
Task descriptions use the learner’s first-person perspective: “I”, “me”, and
“my” refer to the learner; “you” and “tutor” refer to the AI. Task creation offers
localized examples and persistent guidance for this convention. Explicit learner
and tutor roles take precedence over ambiguous wording in older tasks. During
spoken dialogue each participant naturally speaks in their own character.

The product should avoid front-loading large amounts of teaching before the learner speaks.

### 5.2 During the task

The learner speaks naturally with the AI tutor in L2.

The tutor may:

- respond naturally in L2;
- answer a short L1 question;
- give a short vocabulary or grammar hint;
- mark task criteria as completed;
- signal that the interaction has naturally reached completion.

The realtime tutor should not analyze or catalogue linguistic errors. Error
discovery belongs to post-session evaluation so conversation remains focused on
communication and task completion.

### 5.3 Immediately after the task

The system evaluates the session and produces a small number of prioritized learning observations.

Each selected item should include, where relevant:

- what the learner said;
- the preferred form;
- a concise explanation;
- an example from the learner's own conversation;
- one or more short retrieval prompts.

The learner should actively produce the corrected language before the item is considered reviewed.

### 5.4 Later review

Learning items should reappear after the session using a simple spaced schedule.

The MVP does not require a sophisticated adaptive spaced-repetition algorithm.

Review should prioritize productive recall where possible.

Examples:

- L1 cue → learner produces L2;
- situation → learner produces L2 phrase;
- question → learner answers using the target structure;
- audio prompt → learner responds aloud.

### 5.5 Reuse in future conversation

The system should retain important learning patterns and use them to influence future tasks.

If a learner repeatedly struggles with a concept, future tasks should create natural opportunities to use that concept again.

This is a core part of the product vision, even if the first implementation uses simple rules.

---

## 6. MVP Task Types

### 6.1 Roleplay task

Examples:

- order an ice cream;
- buy a train ticket;
- check into a hotel;
- ask for directions;
- explain symptoms to a doctor.

A roleplay task must define explicit completion criteria.

Example:

```yaml
type: roleplay

learner_role: customer
agent_role: ice_cream_vendor

objective:
  order an ice cream

completion_criteria:
  - choose_flavour
  - choose_size
  - respond_to_price
  - complete_purchase
```

### 6.2 Visual description task

The learner receives an image and describes or discusses it.

The image may contain target vocabulary or structures the learner is expected to encounter.

Example:

```yaml
type: visual_description

asset: image_123

objective:
  describe the picture

target_concepts:
  - Tisch
  - Tasse
  - Stuhl
  - Pflanze

completion_criteria:
  - produce_meaningful_description
  - discuss_at_least_3_visible_objects
```

Visual description must use the same session, evaluation, and review pipeline as roleplay.

AI image generation is not required at runtime for the MVP. Curated or pre-generated images are sufficient.

---

## 7. Realtime Tutor Behavior

The realtime tutor is a conversation partner and interaction-evidence
collector. It is not a linguistic evaluator.

### 7.1 Language behavior

The tutor should:

- primarily speak L2;
- allow the learner to temporarily use L1;
- answer short L1 questions efficiently;
- avoid long teaching digressions during the task;
- return quickly to the task after a hint;
- adjust language complexity to learner ability;
- maintain a supportive but natural tone.

Example:

Learner:

> Ich war gestern im ... uh, how do you say cinema?

Preferred tutor response:

> Kino.

Then allow the learner to continue.

### 7.2 Error behavior

For a non-blocking error such as:

> Ich habe ein Film gesehen.

the tutor should usually continue naturally. The post-session evaluator is
responsible for discovering and analyzing the error from the retained evidence.

If the learner's meaning is unclear enough that communication breaks down, the tutor may ask a short clarification question.

### 7.3 Hints

Hints should be minimal.

Hints may be:

- lexical;
- translation;
- grammar;
- comprehension;
- pronunciation;
- sentence starter.

Hints are learning evidence because they indicate that the learner required assistance.

### 7.4 Task progress

The tutor should record evidence when a completion criterion appears to have been satisfied.

Task success must not depend on perfect language.

---

## 8. Realtime Structured Events

The realtime tutor has exactly two tools: `mark_task_criterion_complete` and
`complete_task`. Hints remain conversational; vocabulary is saved through the
personal dictionary UI after the conversation. Historical hint, vocabulary, and
language-switch events remain readable but are no longer produced by tutor tools.

### 8.1 `mark_task_criterion_complete(...)`

Records evidence that a task requirement has been met.

Example:

```json
{
  "event": "task_criterion_completed",
  "criterion_id": "choose_flavour",
  "evidence_turn_ids": ["turn_011"],
  "confidence": 0.99
}
```

### 8.2 `complete_task(...)`

Signals that the conversational interaction appears to have reached its natural end.

This should be treated as a completion request, not unquestioned success.

The backend should determine the final task outcome from the completion criteria.

Possible outcomes include:

- completed;
- partially_completed;
- abandoned;
- timed_out.

---

## 9. Evaluation

### 9.1 Purpose

The evaluation phase turns session evidence into trustworthy learning observations.

The evaluator is the sole owner of linguistic error discovery. It should be
conservative and distinguish proposals from verified learning observations.

### 9.2 Inputs

Evaluation should consider:

- post-session evaluation transcript;
- learner audio when needed;
- realtime transcript;
- realtime structured events;
- task definition;
- task completion evidence;
- learner profile;
- previous learner patterns where relevant.

### 9.3 Output

Evaluation should first produce structured utterance-level findings rather than
only prose or a single canonical correction. A finding may contain multiple
independently classified annotations because linguistic problems often interact
within one spoken utterance.

Example:

```json
{
  "finding_kind": "error",
  "utterance": "Welche Eis du hast?",
  "intended_meaning": "Which ice-cream flavours do you have?",
  "evidence": [
    {
      "turn_id": "turn_018",
      "transcript_excerpt": "Welche Eis du hast?"
    }
  ],
  "annotations": [
    {
      "phenomenon": "syntax.word_order",
      "confidence": 0.97
    },
    {
      "phenomenon": "morphosyntax.agreement",
      "confidence": 0.91
    }
  ],
  "confidence": 0.97,
  "recommended_for_review": true
}
```

A repair considered during classification is an internal diagnostic hypothesis,
not necessarily a complete or learner-facing correction. Complete explanations,
preferred forms, and natural alternatives belong to the post-task learning
experience and may be generated interactively from the verified finding.

When a verified finding contains multiple annotations, each accepted annotation
becomes a separate learning observation. This preserves one conversational
finding for review while allowing progress in word order, nominal form,
pragmatics, or another stable phenomenon to be measured independently.

### Experimental simple evaluator

`simple_audio_text_v1` is the experimental learner-review default and an alternative to the classified
pipeline described above. Transcript and blind Realtime evaluators independently
find errors in each complete learner contribution, then an adjudicator reconciles
the proposals. Pauses do not split a contribution; intervening tutor speech does.
Preferred-language help questions are not errors or vocabulary-gap findings.

This strategy produces concise error descriptions and suggested corrections without
taxonomy or confidence scores. Its audio detector uses a minimal audio-only prompt. Detector explanations
may be in the target language; the adjudicator writes learner-facing explanations
and optional corrections in the preferred language, preserving target-language
examples. During development, all supported and uncertain findings
are visible; uncertainty includes an explanation. Detector proposals, their suggested corrections, and adjudicator outputs remain
inspectable per learner contribution. Audio readings do not edit the transcript.
Detailed teaching belongs to the later conversation review tutor. These
experimental findings do not update learner patterns or progress. The normal
2–4-priority selection and classified-observation contract remain applicable to
existing strategies; this experiment deliberately does not filter findings by
priority. See ADR 0026.

### 9.4 Evaluation proposal → observation → pattern → review item

These concepts must remain separate.

```text
evaluation proposal
        ↓
verified observation
        ↓
grouped learning pattern
        ↓
selected review item
```

A model-generated observation must not immediately overwrite the learner model.

Meaningful learner-model changes should retain evidence explaining why the system believes them.

### 9.5 Classification supports longitudinal measurement

The primary purpose of controlled error classification is to measure whether a
learner improves within stable linguistic phenomenon types over time. A single
utterance may provide evidence for several phenomena, and an otherwise
grammatical utterance may provide pragmatic evidence when it performs the wrong
communicative function in context.

Classification must remain cross-language and evidence-backed. Learner-specific
progress should be inferred from classified outcomes on relevant production
opportunities, not merely from the absence of detected errors. Confidence,
uncertainty, task context, and source evidence must remain available so weak
model judgments do not become false mastery signals.

---

## 10. Conversation Evidence and Audio

For spoken sessions, audio is the underlying source evidence. For written sessions,
the exact submitted messages are the original evidence.

The post-session evaluation transcript is the primary working representation for grammar, vocabulary, syntax, and task analysis.

Realtime transcripts must not be assumed to be verbatim.

The system should preserve a distinction between:

- `live_transcript`;
- `evaluation_transcript`.

The evaluation transcript should attempt to preserve learner mistakes rather than silently normalize them.

Audio should be consulted directly when:

- transcription is uncertain;
- two forms are acoustically ambiguous;
- pronunciation is being evaluated;
- stress, rhythm, pauses, or fluency matter;
- a learning observation requires verification.

The production-default MVP evaluation should not require sending the full
session audio through a multimodal evaluator until that approach has been
validated against representative conversations. The system must retain the
transcript-first strategy and its targeted timestamped audio inspection behind
a replaceable evaluation boundary.

An experimental audio-first strategy may inspect learner turns chronologically
to discover review-worthy moments from speech details that transcription loses.
It should receive tutor turns as text, each learner turn as audio plus an
independent evaluation transcript, and only task/context evidence available up
to that turn. Initial experiments must persist raw diagnostic opportunities
without promoting them directly to verified learning observations. Correction,
controlled classification, and recommendation remain separate later stages.

An experimental hybrid strategy may run blind active-window audio discovery and
evaluation-transcript discovery independently, combine their candidate evidence,
and adjudicate it in a later language-analysis stage. The audio branch must not
receive the active learner transcript or the text branch's findings. Both
branches may use only preceding conversation context and the active evidence
window. The simple strategy is the experimental default for learner-facing
conversation review; hybrid remains selectable. Its observations may be published into that review, but
must remain ineligible for learner-pattern and longitudinal progress updates
until a later quality decision explicitly promotes them. Diagnostic reruns must
not replace the published learner review or update learner progress.

---

## 11. Post-Task Learning Experience

After evaluation, select approximately 2–4 priorities.

Priority should favor items that are:

- repeated;
- high-confidence;
- important for communication;
- relevant to the task;
- useful for the learner's level;
- likely to recur;
- explicitly saved or requested by the learner.

A learning item should normally include:

1. evidence from the learner's own speech;
2. a corrected or preferred form;
3. a concise explanation;
4. an immediate retrieval exercise;
5. one new production example;
6. scheduling for later review.

### 11.1 Annotated conversation review

After evaluation, the learner should be able to replay the retained
conversation where audio remains available and follow a timestamped transcript.
Accepted learning observations should appear at their evidence positions so the
learner can hear the relevant phrase in its original conversational context.

The experience should:

- distinguish learner and tutor turns;
- seek from an observation to the relevant audio span;
- show what the evaluator believes was said and the independently classified
  issues attached to that utterance;
- let the learner request explanations, complete corrections, and more natural
  alternatives from a later pedagogical interaction rather than treating one
  evaluator repair as the canonical answer;
- disclose when historical audio alignment is approximate or audio has expired;
- preserve the distinction between live transcript, evaluation transcript,
  proposal, and accepted observation.

Diagnostic views may additionally expose uncertain and rejected proposals for
quality review. Those internal diagnostics are not learner corrections and
must not be presented as verified mistakes.

---

## 12. Learner Model

The learner model should accumulate evidence over time.

It may eventually track:

- vocabulary known / learning / uncertain;
- recurring grammar patterns;
- hint dependence;
- review performance;
- successful spontaneous reuse;
- task history.

For the MVP, this model should remain simple.

Do not attempt to calculate highly precise proficiency percentages from limited evidence.

Every significant conclusion should remain traceable to source observations.

---

## 13. Success Metrics

The product should distinguish learning metrics from engagement metrics.

### Primary learning metrics

- delayed productive recall after 1 day;
- delayed productive recall after 7 days;
- successful spontaneous reuse in later conversation;
- reduction in recurrence of the same error pattern;
- reduced need for hints on previously studied vocabulary.

### Secondary product metrics

- tasks completed;
- speaking minutes;
- review completion;
- return rate;
- learner-reported usefulness and comfort.

Session duration alone is not a sufficient success metric.

---

## 14. MVP Non-Goals

The MVP should not attempt to build:

- formal CEFR placement testing;
- native-like accent scoring;
- comprehensive pronunciation scoring;
- a full grammar curriculum;
- a complete language course;
- complex gamification;
- social features;
- live AI image generation for every visual task;
- dozens of exercise types;
- sophisticated adaptive spaced repetition;
- highly precise mastery percentages;
- exhaustive correction of every mistake.

---

## 15. Product Hypotheses to Validate

### H1 — Personalized extraction

Learning items extracted from the learner's own conversations improve later recall compared with conversation-only practice.

### H2 — Retrieval

Immediate productive retrieval after explanation improves retention compared with explanation alone.

### H3 — Reuse

Deliberately eliciting previously learned items in future conversations improves spontaneous production.

### H4 — Selective correction

Selective post-task correction preserves speaking flow while still improving accuracy.

### H5 — Personal context

Vocabulary and grammar learned from the learner's own conversational context are retained better than equivalent generic review material.

---

## 16. MVP Definition of Done

The MVP is successful as a product prototype when a learner can:

1. create or use a learner profile;
2. select a roleplay or visual-description task;
3. complete a realtime spoken interaction;
4. ask for L1 help during the interaction;
5. have hints and task progress recorded during the interaction, and errors discovered during post-session evaluation;
6. have audio and timestamped transcripts stored according to policy;
7. finish the task and receive a structured evaluation;
8. review a small number of prioritized learning points;
9. complete immediate productive retrieval;
10. receive those items again in later review;
11. have later performance stored as new learner evidence.

The MVP does not need to prove long-term learning efficacy before launch, but it must make that efficacy measurable.

## 17. Personal Dictionary

Learners can maintain private dictionary entries containing a language, name,
notes and optional alternative surface forms. The entry name itself is always
matched, even when there are no alternatives. A nonempty description or note is
required to create or update an entry. Notes belong to the entry and are shared
by every form. Saving an entry records learner intent, not a claim of mastery or
an accepted evaluation observation.

In web conversation review and in practice after the conversation has ended,
the same dictionary transcript component colors saved words and provides their
entry names and descriptions on hover. Selecting or tapping a word opens its
notes, including on touch devices. Dictionary lookup remains unavailable during
an active practice conversation. Selecting a word shows all matching individual and
multi-word entries. Forms may be consecutive or separated by a bounded gap
(e.g. `habe … gesehen`). Selecting a match highlights its participating words;
intervening words remain unhighlighted. Overlapping and ambiguous matches are
allowed. Learners can select multiple words, create entries, attach forms to
existing entries, preview patterns, and edit or delete entries in a dictionary
screen. Forms match case-insensitively and accent-sensitively within one
sentence and transcript segment; gap limits are editable from zero to 20 words.

New entries created from the dictionary screen use the learning language selected
on the overview. The dictionary is scoped to that language, without language
labels or a separate language filter.
Entries created from a transcript use that conversation’s language. Editing an
existing entry preserves its language.

The first delivery provides shared backend contracts and the web UI. Automatic
conjugation generation, grammatical disambiguation, native mobile dictionary
screens, and automatic conversion of realtime vocabulary events are deferred.

### 17.1 Main entries and children

An independent main entry may have children; a child has one main entry and no
children. Both have their own notes and patterns. Parents must belong
to the same learner and language. Existing entries remain independent main entries.
Identically spelled forms may belong to different entries.

Selecting transcript words opens tabs for directly matching entries: children
first, then shorter matches. One tab's notes are shown at a time. Each child shows
an expandable main-entry reference with shared notes. Ambiguous tab
labels include their main entry. Parent relationships alone do not create tabs.
The learner can reassign a child or make it independent in the editor. A main
entry with children cannot be deleted until those children are reassigned or detached.

### 17.2 Descriptions and field guidance

Example sentences are editable text in the description, not a separate field.
Creating an entry from a transcript prefills its description with `Example: `
followed by the source passage. Existing descriptions are never overwritten when
editing an entry or attaching a form. Legacy examples are appended to descriptions
in their original order during migration. Field help is available through info
buttons on hover, keyboard focus, and click/tap; Escape dismisses it. Alternative
forms share one entry's notes, while children have their own notes.

The dictionary toolbar has a search input with placeholder `Search` and an `Add`
action on its right. Opening the editor replaces that action with a `Cancel` tab
attached to the editor’s upper-right edge; cancelling closes the editor.

Existing dictionary entries are edited inside their own cards, separately from
the Add panel. A top-right Edit action opens the card editor. Delete is available
only while editing and requires an explicit confirmation; cancelling deletion
keeps the entry. The Add panel is separated from the search input by the same
spacing used between Search and its attached Cancel tab.

Dictionary browsing and transcript lookup are always scoped to the learner and
selected language. Browsing loads entries in pages; transcript lookup considers
the complete dictionary regardless of browsing pages. A lookup remains pending
until all matches have been checked. Failure or a dictionary change during lookup
shows a retry action rather than presenting incomplete highlights as complete.

### Optional task vocabulary

Learners may generate relevant helpful phrases while creating a task or on demand in
its conversation. Each item is a pair of strings: target-language wording and
primary-language meaning; either string may contain several equivalent words.
A + action translates a learner-supplied primary-language meaning into the target
language. Keywords never block starting or completing a conversation. During the
conversation they appear in an initially collapsed box below completion goals.
Words use the dictionary selection flow, with their meaning prefilled instead of
an example sentence. Saving a dictionary entry remains an explicit learner action.

## 18. Written Task Conversations

Before starting an existing task, learners may choose Speak or Write. Speech is
selected by default; the choice is fixed for that session. Both modes use the
same roles, required/optional completion goals, helpful phrases, and outcome
rules. Writing needs no microphone. The tutor answers typed messages in the
target language, provides brief preferred-language help on request, and leaves
linguistic correction to post-task review.

Written messages are retained exactly, including spelling and formatting.
After the conversation, written review links feedback to source messages and
supports dictionary lookup and the review tutor without audio controls or
missing-audio warnings. History distinguishes written and spoken conversations.
A refreshed written practice page restores saved messages and pending replies.

The initial written evaluator returns up to four useful supported or uncertain
findings from the complete conversation. It assesses written language, ignores
intentional preferred-language help questions and their quoted examples, and
does not assess pronunciation, spoken fluency, or typing speed. Uncertainty is
visible. Initial written findings do not update learner patterns, mastery, or
scheduled review items. More elaborate evaluation remains future work. See ADR 0031.
