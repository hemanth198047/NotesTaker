import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import { isSafeUrl } from '../domain/sanitize';
import { MathInline, MathBlock } from './math';
import { Find } from './find';
import { WikiLink } from './wikiLink';

export function buildExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && isSafeUrl(url) },
    }),
    Highlight,
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: false }),
    TableRow, TableHeader, TableCell,
    Details.configure({ persist: true, HTMLAttributes: { class: 'details' } }),
    DetailsSummary, DetailsContent,
    MathInline, MathBlock, WikiLink,
    Find,
    Placeholder.configure({ placeholder: 'Start writing. Type “/” for blocks, “- [ ] ” for a checklist or “## ” for a heading.' }),
  ];
}
