export interface Template { id: string; name: string; description: string; title: string; markdown: string; tags: string[] }

export const TEMPLATES: Template[] = [
  { id: 'blank', name: 'Blank page', description: 'Start with nothing.', title: '', markdown: '', tags: [] },
  {
    id: 'lecture', name: 'Lecture notes', description: 'Key ideas, examples, questions to ask.', title: 'Lecture: ', tags: ['lecture'],
    markdown: `## Key ideas

-

## Examples worked in class

-

## Questions to follow up

- [ ]

## Summary in my own words

`,
  },
  {
    id: 'cornell', name: 'Cornell notes', description: 'Cues, notes and a summary, in that order.', title: 'Cornell: ', tags: ['lecture'],
    markdown: `## Cues and questions

-

## Notes

-

---

## Summary

`,
  },
  {
    id: 'reading', name: 'Reading notes', description: 'Source, claims, evidence, my reaction.', title: 'Reading: ', tags: ['reading'],
    markdown: `**Source:**

## Main claim

## Evidence

-

## What I agree or disagree with

## Quotes to cite (with page numbers)

>
`,
  },
  {
    id: 'problems', name: 'Problem set', description: 'A checklist of problems with space for working.', title: 'Problem set ', tags: ['homework'],
    markdown: `## Problems

- [ ] 1.
- [ ] 2.
- [ ] 3.

## Working

## Stuck on

`,
  },
  {
    id: 'exam', name: 'Exam review', description: 'Topics, weak spots and a plan.', title: 'Exam review: ', tags: ['exam'],
    markdown: `## Topics to cover

- [ ]

## Weak spots

-

## Plan for the week

- [ ] Monday:
- [ ] Wednesday:
- [ ] Friday: past paper under time
`,
  },
];
