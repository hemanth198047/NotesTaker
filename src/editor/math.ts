import { Node, InputRule, mergeAttributes } from '@tiptap/core';
import { MAX_LATEX } from '../domain/sanitize';

/** Fired on the editor DOM when someone clicks a formula. EditorPane listens and opens the edit dialog. */
export const MATH_EDIT_EVENT = 'marginalia:math-edit';
export interface MathEditDetail { pos: number; latex: string; block: boolean }

type KatexModule = typeof import('katex');
let katexPromise: Promise<KatexModule['default']> | null = null;
/** KaTeX and its stylesheet are fetched only when a note actually contains a formula. */
export function loadKatex() {
  katexPromise ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => m.default);
  return katexPromise;
}

export async function renderLatex(el: HTMLElement, latex: string, block: boolean) {
  if (!latex.trim()) { el.textContent = block ? 'Empty formula. Click to edit.' : '∑'; el.classList.add('math-empty'); el.classList.remove('math-error'); return; }
  el.classList.remove('math-empty');
  try {
    const katex = await loadKatex();
    katex.render(latex, el, { displayMode: block, throwOnError: true, trust: false, strict: 'ignore', maxSize: 50, maxExpand: 500, output: 'htmlAndMathml' });
    el.classList.remove('math-error');
  } catch (e) {
    el.classList.add('math-error');
    el.textContent = `Invalid formula: ${(e as Error).message.replace(/^KaTeX parse error: /, '').slice(0, 120)}`;
  }
}

function makeMath(name: 'mathInline' | 'mathBlock') {
  const block = name === 'mathBlock';
  return Node.create({
    name,
    group: block ? 'block' : 'inline',
    inline: !block,
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return { latex: { default: '', parseHTML: (el) => (el.getAttribute('data-latex') ?? '').slice(0, MAX_LATEX), renderHTML: (a) => ({ 'data-latex': a.latex }) } };
    },
    parseHTML() { return [{ tag: `${block ? 'div' : 'span'}[data-math="${block ? 'block' : 'inline'}"]` }]; },
    renderHTML({ HTMLAttributes }) { return [block ? 'div' : 'span', mergeAttributes(HTMLAttributes, { 'data-math': block ? 'block' : 'inline' })]; },
    renderText({ node }) { return String(node.attrs.latex ?? ''); },
    addNodeView() {
      return ({ node, getPos, editor }) => {
        const dom = document.createElement(block ? 'div' : 'span');
        dom.className = `math ${block ? 'math-block' : 'math-inline'}`;
        dom.setAttribute('role', 'math');
        dom.setAttribute('data-latex', node.attrs.latex);
        dom.title = 'Edit formula';
        if (editor.isEditable) dom.tabIndex = 0;
        const open = () => {
          const pos = typeof getPos === 'function' ? getPos() : undefined;
          if (pos === undefined || !editor.isEditable) return;
          editor.view.dom.dispatchEvent(new CustomEvent<MathEditDetail>(MATH_EDIT_EVENT, { bubbles: true, detail: { pos, latex: node.attrs.latex, block } }));
        };
        dom.addEventListener('click', (e) => { e.preventDefault(); open(); });
        dom.addEventListener('keydown', (ev) => { const e = ev as KeyboardEvent; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
        void renderLatex(dom, node.attrs.latex, block);
        return {
          dom,
          update: (n) => {
            if (n.type.name !== name) return false;
            if (n.attrs.latex !== node.attrs.latex) { node = n; dom.setAttribute('data-latex', n.attrs.latex); void renderLatex(dom, n.attrs.latex, block); }
            return true;
          },
          stopEvent: () => true,
          ignoreMutation: () => true,
        };
      };
    },
    addInputRules() {
      if (block) {
        // "$$" then a space or Enter at the start of an empty line makes a formula block.
        return [new InputRule({ find: /^\$\$\s$/, handler: ({ state, range, chain }) => { void state; chain().deleteRange(range).insertContent({ type: 'mathBlock', attrs: { latex: '' } }).run(); } })];
      }
      return [new InputRule({
        find: /(?<![\\$\w])\$([^\s$](?:[^$\n]*[^\s$])?)\$$/,
        handler: ({ range, match, chain }) => { chain().deleteRange(range).insertContent({ type: 'mathInline', attrs: { latex: match[1] } }).run(); },
      })];
    },
  });
}

export const MathInline = makeMath('mathInline');
export const MathBlock = makeMath('mathBlock');
