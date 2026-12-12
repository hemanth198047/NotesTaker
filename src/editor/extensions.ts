import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import { Extension, InputRule } from '@tiptap/core';
import { isSafeUrl } from '../domain/sanitize';
import { CodeBlock } from './code';
import { MathInline, MathBlock } from './math';
import { Find } from './find';
import { WikiLink } from './wikiLink';
import { Footnote } from './footnote';
import { InlineCalc } from './calc';
import { Outliner } from './outliner';
import { BlockIds } from './blockIds';
import { BlockEmbed, QueryBlock } from './embeds';
import { WebEmbed } from './webEmbed';
import { ImageNode, AttachmentNode, AudioMarks, MediaDrop } from './media';

/** "- [ ] " is the Markdown way to start a checklist, so honour it even though "- " has already made a bullet. */
const DashChecklist = Extension.create({
  name: 'dashChecklist',
  addInputRules() {
    return [new InputRule({
      find: /^\[( |x)?\]\s$/,
      handler: ({ state, range, chain }) => {
        const $f = state.doc.resolve(range.from);
        if ($f.node(-1)?.type.name !== 'listItem' || $f.node(-2)?.type.name !== 'bulletList') return null;
        const checked = state.doc.textBetween(range.from, range.to).includes('x');
        chain().deleteRange(range).liftListItem('listItem').toggleTaskList().updateAttributes('taskItem', { checked }).run();
        return undefined;
      },
    })];
  },
});

/** When a note is being edited together (H02), its text lives in a shared Yjs document and each person's cursor is shown. */
export interface LiveBinding { doc: Y.Doc; awareness: Awareness; user: { name: string; color: string } }
export function buildExtensions(live?: LiveBinding) {
  return [
    StarterKit.configure({
      codeBlock: false,
      ...(live ? { undoRedo: false } : {}),
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && isSafeUrl(url) },
    }),
    CodeBlock,
    Highlight,
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow, TableHeader, TableCell,
    Details.configure({ persist: true, HTMLAttributes: { class: 'details' } }),
    DetailsSummary, DetailsContent,
    MathInline, MathBlock, WikiLink, Footnote,
    Find, InlineCalc, Outliner, BlockIds, BlockEmbed, WebEmbed, QueryBlock, ImageNode, AttachmentNode, AudioMarks, MediaDrop,
    DashChecklist,
    ...(live ? [Collaboration.configure({ document: live.doc }), CollaborationCaret.configure({ provider: { awareness: live.awareness }, user: live.user })] : []),
    Placeholder.configure({ placeholder: 'Start writing. Type “/” for blocks, “- [ ] ” for a checklist or “## ” for a heading.' }),
  ];
}
