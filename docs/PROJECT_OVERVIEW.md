# Project overview

[Documentation home](README.md)

## The problem

Learning often begins with an interesting observation: a physical phenomenon, an unfamiliar concept, a personal pattern or an unexpected relationship between two subjects. Conventional search and AI chat tools are excellent at retrieving answers, but the answer-first experience can make it easy to skip independent reasoning. Notes taken in separate tools can also become fragmented and difficult to connect across disciplines.

Symposium explores a different approach: capture curiosity, investigate it, develop an explanation and then compare that reasoning with a structured account.

## Our solution

Symposium is a private, cross-dimensional learning workstation. Each observation becomes an entry in a personal knowledge network. Learners can connect observations, explore related ideas visually, record original research and organize their findings.

AI assists this process in two stages. The first stage frames the problem and prompts investigation without immediately presenting its solution. The second stage provides an explanation after the learner explicitly chooses to reveal it.

The system is designed for exploration rather than for simply collecting answers.

## Intended users

- Students developing conceptual understanding beyond memorization.
- Self-directed learners connecting ideas across science, mathematics, technology, philosophy and other disciplines.
- Curious individuals building a personal repository of questions and insights.
- Learners who want to document their own reasoning alongside AI-assisted explanations.

## What makes Symposium different?

| Conventional answer-first workflow | Symposium's learning workflow |
| --- | --- |
| Start with a question and receive an answer | Start with a question and investigate before revealing the explanation |
| Separate notes and conversations | A connected workspace of observations, relationships and research |
| Primarily linear navigation | Multiple visual representations of a knowledge network |
| AI-generated content can dominate the process | Independent personal research remains a distinct part of the workflow |

Symposium is not a replacement for teachers, textbooks, scientific evidence or professional advice. It is a tool intended to support curiosity, reasoning and knowledge organization. Educational effectiveness has not yet been measured in a controlled user study.

## Design principles

**Curiosity first.** Preserve the original observation and the questions that motivate it.

**Reason before reveal.** Give the learner room to form a hypothesis.

**Connect disciplines.** Treat relationships as first-class objects of inquiry.

**Preserve learner agency.** Keep personal research separate from generated explanations.

**Represent uncertainty honestly.** Model-generated claims are not presented as externally verified facts.

## Hackathon scope

The submission includes a functional interactive demo, knowledge graph and research workflows, together with an implemented API and database architecture. The live generation worker remains a known runtime integration blocker at the documented checkpoint. See [Testing and reliability](TESTING_AND_RELIABILITY.md).
