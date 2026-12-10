import type { Note, Notebook } from './types';
import { createNote } from './notes';
import { markdownToDoc } from './markdown';
import { newId } from './ids';

const DAY = 86_400_000;
const HOUR = 3_600_000;

interface SampleNote { book: number | null; title: string; tags: string[]; ago: number; pinned?: boolean; favorite?: boolean; md: string }

const BOOKS: { name: string; hue: number }[] = [
  { name: 'Organic Chemistry', hue: 0 },
  { name: 'Cell Biology', hue: 3 },
  { name: 'Linear Algebra', hue: 5 },
  { name: 'Reading', hue: 6 },
];

const NOTES: SampleNote[] = [
  {
    book: null, title: 'Welcome to Marginalia', tags: ['start-here'], ago: 20 * 60_000, favorite: true,
    md: `Everything you write is saved on this device first, so it works on a train with no signal.

## Try these

- [ ] Press **Ctrl/⌘ + K** to jump to any note or command
- [ ] Select some text and press **Ctrl/⌘ + Shift + H** to ==highlight== it
- [ ] Add a tag such as \`exam\` or \`chem/organic\` from the bar under the title
- [ ] Pin this note, then archive it, then find it again in *Archive*
- [ ] Open **Settings → Your data** and download a backup

## Good to know

Deleted notes stay in Trash for 30 days. The sample notes in this app are just examples; remove them any time from Settings.`,
  },
  {
    book: 0, title: 'Nucleophilic substitution: SN1 vs SN2', tags: ['chem/organic', 'exam'], ago: 3 * HOUR, pinned: true,
    md: `## The two mechanisms

**SN2** is one concerted step. The nucleophile attacks from the back side while the leaving group departs, so the stereocentre is *inverted* (Walden inversion). Rate = k[RX][Nu].

**SN1** is two steps. The leaving group leaves first, forming a carbocation, and the nucleophile then attacks either face, so you get mostly *racemisation*. Rate = k[RX].

## What favours which

- Substrate: methyl and primary favour SN2; tertiary favours SN1. Secondary can go either way.
- Nucleophile: strong and unhindered favours SN2; weak (water, alcohols) is fine for SN1.
- Solvent: polar aprotic (DMSO, acetone, DMF) favours SN2; polar protic (water, ethanol) stabilises the carbocation and favours SN1.
- Leaving group: I⁻ > Br⁻ > Cl⁻ >> F⁻. Both mechanisms need a good one.

## Check yourself

- [x] Why does a tertiary halide not do SN2?
- [ ] Predict the product and stereochemistry for (R)-2-bromobutane + NaOH in acetone
- [ ] Why does adding water speed up an SN1 reaction?`,
  },
  {
    book: 0, title: 'Functional groups cheat sheet', tags: ['chem/organic'], ago: 2 * DAY,
    md: `- Alcohol: R–OH
- Ether: R–O–R'
- Aldehyde: R–CHO; ketone: R–CO–R'
- Carboxylic acid: R–COOH
- Ester: R–COOR'
- Amine: R–NH₂; amide: R–CONH₂
- Alkyl halide: R–X

## Reactivity order for acyl derivatives

Acyl chloride > anhydride > ester ≈ carboxylic acid > amide.`,
  },
  {
    book: 0, title: 'Lab 4: Recrystallisation of acetanilide', tags: ['chem/organic', 'lab'], ago: 5 * DAY,
    md: `**Aim:** purify crude acetanilide and check purity by melting point.

## Procedure

- [x] Dissolve crude solid in the minimum volume of hot water
- [x] Hot filtration to remove insoluble impurities
- [x] Cool slowly to room temperature, then in an ice bath
- [x] Vacuum filter and wash with a little ice-cold water
- [ ] Dry overnight and record the mass
- [ ] Melting point (literature value is about 114 °C)

## Notes

Cooling too quickly gave small, impure crystals on the first attempt. Slow cooling gave long needles.`,
  },
  {
    book: 1, title: 'Mitochondria and ATP synthesis', tags: ['bio/metabolism', 'exam'], ago: 1 * DAY + 2 * HOUR, favorite: true,
    md: `## Where each stage happens

1. Glycolysis: cytosol
2. Pyruvate oxidation and the citric acid cycle: mitochondrial matrix
3. Electron transport chain: inner mitochondrial membrane

## Chemiosmosis

Complexes I, III and IV pump protons from the matrix into the intermembrane space. The resulting gradient drives protons back through **ATP synthase**, which makes ATP from ADP and phosphate.

## Numbers to remember

- NADH → about 2.5 ATP, FADH₂ → about 1.5 ATP
- Total yield per glucose is roughly 30 to 32 ATP, lower than the older textbook figure of 36 to 38

> Cyanide blocks complex IV, so the whole chain backs up and ATP production stops.`,
  },
  {
    book: 1, title: 'Cell cycle checkpoints', tags: ['bio/cell-cycle'], ago: 4 * DAY,
    md: `## Three checkpoints

- **G1/S (restriction point):** is the cell big enough, is the environment good, is the DNA undamaged? p53 and Rb act here.
- **G2/M:** is DNA fully replicated and undamaged? Cyclin B–CDK1 activity drives entry to mitosis.
- **Spindle assembly checkpoint (metaphase to anaphase):** are all chromosomes attached to the spindle? The APC/C is held back until they are.

## Why it matters

Loss of checkpoint control is a hallmark of cancer.`,
  },
  {
    book: 2, title: 'Eigenvalues: what they mean', tags: ['maths/linear-algebra', 'exam'], ago: 6 * HOUR,
    md: `An eigenvector of A is a non-zero vector v with Av = λv: the matrix only stretches it by the eigenvalue λ.

## How to find them

1. Solve det(A − λI) = 0 for λ
2. For each λ, solve (A − λI)v = 0

## Worked example

A = [[4, 1], [2, 3]]

det(A − λI) = (4 − λ)(3 − λ) − 2 = λ² − 7λ + 10 = (λ − 5)(λ − 2), so λ = 5 or 2.

- λ = 5 gives v = (1, 1)
- λ = 2 gives v = (1, −2)

## Sanity checks

The trace (4 + 3 = 7) equals the sum of the eigenvalues, and the determinant (12 − 2 = 10) equals their product.`,
  },
  {
    book: 2, title: 'Problem set 5', tags: ['maths/linear-algebra', 'homework'], ago: 1 * DAY,
    md: `Due Friday.

- [x] 1. Find the eigenvalues of a 2×2 matrix
- [x] 2. Diagonalise the matrix from question 1
- [ ] 3. Show that similar matrices share eigenvalues
- [ ] 4. Compute A¹⁰ using the diagonalisation
- [ ] 5. Which matrices are *not* diagonalisable? Give an example

## Stuck on

Question 3: I know det(P⁻¹AP − λI) is involved but can't see the factoring step.`,
  },
  {
    book: 3, title: 'Reading notes: how to study effectively', tags: ['reading', 'study-skills'], ago: 8 * DAY,
    md: `**Main idea:** rereading and highlighting feel productive but build less lasting memory than testing yourself.

## Techniques with good evidence

- **Retrieval practice:** close the notes and write down what you remember
- **Spacing:** several shorter sessions beat one long one
- **Interleaving:** mix problem types instead of blocking them
- **Elaboration:** explain why, not just what

## To try this week

- [ ] Turn each lecture's summary into five questions
- [ ] Review them two days later, without looking`,
  },
  {
    book: null, title: 'Midterm study plan', tags: ['exam', 'planning'], ago: 10 * HOUR,
    md: `- [x] Collect past papers for all three courses
- [ ] Monday: SN1/SN2 problems, 45 minutes
- [ ] Tuesday: eigenvalue drill, then problem set 5
- [ ] Wednesday: ATP synthesis diagram from memory
- [ ] Thursday: full past paper under time
- [ ] Friday: rest properly`,
  },
  { book: null, title: '', tags: [], ago: 40 * 60_000, md: `Ask in office hours: why does a bulky nucleophile prefer elimination over substitution?` },
];

export function buildSample(deviceId: string, now = Date.now()): { notes: Note[]; notebooks: Notebook[] } {
  const notebooks: Notebook[] = BOOKS.map((b, i) => ({
    id: newId(now + i), name: b.name, emoji: null, hue: b.hue, parentId: null, sort: i, examDate: null,
    createdAt: now - 30 * DAY, updatedAt: now - 30 * DAY, state: 'active',
  }));
  const notes = NOTES.map((s) => {
    const { title, doc } = markdownToDoc(s.md, s.title);
    const t = createNote({
      title: s.title || title, doc, deviceId, tags: s.tags, notebookId: s.book === null ? null : notebooks[s.book].id,
      now: now - s.ago, properties: { sample: true },
    });
    t.pinned = !!s.pinned;
    t.favorite = !!s.favorite;
    t.updatedAt = now - s.ago;
    return t;
  });
  return { notes, notebooks };
}
