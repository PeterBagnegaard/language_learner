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
- what the realtime tutor thinks may be an error;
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

The learner sees a short description of what they are trying to accomplish.

The product should avoid front-loading large amounts of teaching before the learner speaks.

### 5.2 During the task

The learner speaks naturally with the AI tutor in L2.

The tutor may:

- respond naturally in L2;
- answer a short L1 question;
- give a short vocabulary or grammar hint;
- record a candidate learning event silently;
- mark task criteria as completed;
- record vocabulary the learner explicitly asks to save;
- signal that the interaction has naturally reached completion.

The tutor should not surface every detected mistake during the conversation.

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

The realtime tutor is a conversation partner and evidence collector. It is not the final evaluator.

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

the tutor should usually continue naturally and silently record a candidate learning event.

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

The realtime system should support structured events equivalent to the following logical operations.

The exact API/tool names may differ in implementation.

### 8.1 `record_hint(...)`

Records that the learner received assistance.

Example:

```json
{
  "event": "hint_used",
  "turn_id": "turn_018",
  "hint_type": "lexical",
  "requested_by": "learner",
  "source_language": "en",
  "source_expression": "cinema",
  "target_language": "de",
  "target_expression": "Kino",
  "timestamp_ms": 45230
}
```

Hints must not automatically become review items.

They are evidence for later evaluation.

### 8.2 `record_learning_candidate(...)`

Records that the realtime tutor noticed something worth checking later.

Example:

```json
{
  "event": "learning_candidate",
  "turn_id": "turn_018",
  "candidate_type": "grammar",
  "observed_text": "ein Film",
  "suggested_text": "einen Film",
  "concept": "german.accusative.masculine.indefinite_article",
  "confidence": 0.94,
  "start_timestamp_ms": 46800,
  "end_timestamp_ms": 47400,
  "impact": "non_blocking"
}
```

A candidate is not an authoritative error.

The evaluator may:

- accept it;
- reject it;
- mark it uncertain;
- merge it with related evidence.

The evaluator must also be able to discover errors the realtime tutor did not record.

### 8.3 `mark_task_criterion_complete(...)`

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

### 8.4 `save_user_vocabulary(...)`

Represents an explicit learner request to remember a word or expression.

Example:

```json
{
  "event": "user_saved_vocabulary",
  "turn_id": "turn_023",
  "expression": "Bestellung",
  "language": "de",
  "context": "Ihre Bestellung, bitte.",
  "reason": "explicit_user_save"
}
```

System-detected vocabulary gaps should normally be learning candidates instead.

### 8.5 `complete_task(...)`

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

The evaluator should be more conservative than the realtime tutor.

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

Evaluation should produce structured observations rather than only prose.

Example:

```json
{
  "type": "grammar",
  "concept": "german.accusative.masculine.indefinite_article",
  "evidence": [
    {
      "turn_id": "turn_018",
      "observed": "ein Film",
      "expected": "einen Film"
    }
  ],
  "confidence": 0.97,
  "recommended_for_review": true
}
```

### 9.4 Candidate → observation → pattern → review item

These concepts must remain separate.

```text
learning candidate
        ↓
verified observation
        ↓
grouped learning pattern
        ↓
selected review item
```

A model-generated observation must not immediately overwrite the learner model.

Meaningful learner-model changes should retain evidence explaining why the system believes them.

---

## 10. Conversation Evidence and Audio

Audio is the underlying source evidence.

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

The default MVP evaluation should not require sending the full session audio through a multimodal evaluator when transcript-based evaluation is sufficient.

Instead, the system should be able to inspect targeted timestamped audio segments.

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
5. have hints, candidate errors, and task progress recorded;
6. have audio and timestamped transcripts stored according to policy;
7. finish the task and receive a structured evaluation;
8. review a small number of prioritized learning points;
9. complete immediate productive retrieval;
10. receive those items again in later review;
11. have later performance stored as new learner evidence.

The MVP does not need to prove long-term learning efficacy before launch, but it must make that efficacy measurable.
