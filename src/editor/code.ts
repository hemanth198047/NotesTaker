// Syntax highlighting for code blocks (B05): highlight.js grammars through lowlight, only for the common languages
// a student meets, so the bundle stays small. The language is stored on the block (`language`) and exported to Markdown.
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { createLowlight } from 'lowlight';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import bash from 'highlight.js/lib/languages/bash';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import json from 'highlight.js/lib/languages/json';
import yaml from 'highlight.js/lib/languages/yaml';
import markdown from 'highlight.js/lib/languages/markdown';
import r from 'highlight.js/lib/languages/r';

export const LANGUAGES: { id: string; label: string }[] = [
  { id: '', label: 'Plain text' }, { id: 'javascript', label: 'JavaScript' }, { id: 'typescript', label: 'TypeScript' }, { id: 'python', label: 'Python' }, { id: 'java', label: 'Java' },
  { id: 'c', label: 'C' }, { id: 'cpp', label: 'C++' }, { id: 'csharp', label: 'C#' }, { id: 'go', label: 'Go' }, { id: 'rust', label: 'Rust' }, { id: 'sql', label: 'SQL' },
  { id: 'bash', label: 'Shell' }, { id: 'xml', label: 'HTML / XML' }, { id: 'css', label: 'CSS' }, { id: 'json', label: 'JSON' }, { id: 'yaml', label: 'YAML' }, { id: 'markdown', label: 'Markdown' }, { id: 'r', label: 'R' },
];
const plaintext = () => ({ name: 'plaintext', contains: [] });
export const lowlight = createLowlight({ plaintext, javascript, typescript, python, java, c, cpp, csharp, go, rust, sql, bash, xml, css, json, yaml, markdown, r });
lowlight.registerAlias({ javascript: ['js'], typescript: ['ts'], python: ['py'], bash: ['sh', 'shell', 'zsh'], xml: ['html'], csharp: ['cs'], cpp: ['c++'], markdown: ['md'], yaml: ['yml'] });
export const isKnownLanguage = (l: unknown): l is string => typeof l === 'string' && (l === '' || lowlight.registered(l));
export const CodeBlock = CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext' });
