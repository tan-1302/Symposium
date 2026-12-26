# Learning methodology

[Documentation home](README.md)

## From observation to understanding

Symposium's central idea is a two-stage, heuristic approach to learning. It encourages the learner to investigate a problem and construct a tentative explanation before reading a generated account.

```mermaid
flowchart TD
    A[Capture an observation] --> B[Stage 1: investigation]
    B --> C[Ask questions and examine evidence]
    C --> D[Write personal research and hypotheses]
    D --> E[Explicitly reveal Stage 2]
    E --> F[Compare explanations and refine understanding]
    F --> G[Connect related observations]
    G --> B
```

## Stage 1 — Investigation

Stage 1 is intended to provide the context required to investigate an observation without giving away its central explanation. It frames the phenomenon, its constraints and relevant questions.

The learner is encouraged to identify patterns, consult references, formulate hypotheses and record their reasoning in Personal Research.

## Personal Research

Personal Research is the learner's own record of investigation. It can include notes, rich text, mathematical expressions and references. It remains distinct from generated research so that the learner can compare their original reasoning with the explanation that follows.

This is an opportunity to work independently, not a requirement to produce a perfect answer.

## Stage 2 — Explanation

Stage 2 contains the generated explanation and further context. It is withheld from the initial research view and opened through an explicit reveal action.

The live architecture is designed to store the complete generated research in a durable revision while exposing only the authorized, unlocked projection to the learner. This is different from merely hiding text with CSS.

After reveal, the learner can compare their hypothesis with the explanation, identify mistakes and add follow-up questions.

## Example: Why do soap bubbles display rainbow colours?

The following is an illustrative learning session, not a captured AI response.

| Step | Example |
| --- | --- |
| Observation | A soap bubble displays changing colours as it moves or becomes thinner. |
| Stage 1 | Why do the colours vary across the surface? What changes when the viewing angle, illumination or film thickness changes? |
| Personal Research | Compare reflections from the front and back of a thin film; propose a relationship between colour and film thickness. |
| Stage 2 | Explain thin-film interference: light reflected at different interfaces can interfere constructively or destructively, depending on wavelength, optical path difference and phase changes. |
| Connection | Relate the bubble to oil films, optical coatings and other interference phenomena. |

A learner can then create a Connection between observations and investigate their shared principles.

## Source honesty

The current AI integration uses Groq-hosted language models, without an external web-retrieval provider. Generated explanations may contain mistakes and are labelled as model-generated, not externally verified. Learners should check important claims against trusted references and can maintain their own sources.

In Demo mode, both stages are simulated. The live generation pipeline implements the same intended learning structure, but its complete runtime publication and reveal sequence remains unverified at the documented checkpoint.
