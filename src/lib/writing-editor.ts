import { Extension, Mark } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'
import { AddMarkStep, RemoveMarkStep } from '@tiptap/pm/transform'
import { detectReadingVocab } from './reading-content'
import type { Note } from './cards'

export const WritingGrammar = Mark.create({
  name: 'writingGrammar',
  inclusive: false,
  addAttributes() {
    return {
      id: {
        parseHTML: element => element.getAttribute('data-writing-grammar'),
        renderHTML: ({ id }) => ({ 'data-writing-grammar': id }),
      },
    }
  },
  parseHTML: () => [{ tag: 'span[data-writing-grammar]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
})

export const WritingComment = Mark.create({
  name: 'writingComment',
  inclusive: false,
  addAttributes() {
    return {
      id: { parseHTML: element => element.getAttribute('data-writing-comment-id'), rendered: false },
      text: { parseHTML: element => element.getAttribute('data-writing-comment'), rendered: false },
    }
  },
  parseHTML: () => [{ tag: 'span[data-writing-comment-id][data-writing-comment]' }],
  renderHTML: ({ mark }) => ['span', {
    'data-writing-comment-id': mark.attrs.id,
    'data-writing-comment': mark.attrs.text,
    title: mark.attrs.text,
  }, 0],
})

export const writingVocabKey = new PluginKey<DecorationSet>('writingVocab')
export const WritingVocab = Extension.create({
  name: 'writingVocab',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: writingVocabKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (transaction, previous) =>
          transaction.getMeta(writingVocabKey) ??
          (transaction.steps.every(step => step instanceof AddMarkStep || step instanceof RemoveMarkStep) ? previous : DecorationSet.empty),
      },
      props: { decorations: state => writingVocabKey.getState(state) },
    })]
  },
})

export async function detectWritingVocab(doc: Node, notes: Note[], signal: AbortSignal) {
  const container = document.createElement('p')
  // The shared matcher adds a leading newline for the paragraph.
  let text = '\n'
  const positions: { start: number; end: number; position: number }[] = []
  doc.descendants((node, position) => {
    if (node.isTextblock) text += '\n'
    if (node.type.name === 'hardBreak') text += '\n'
    if (node.text) {
      positions.push({ start: text.length, end: text.length + node.text.length, position })
      text += node.text
    }
  })
  container.textContent = text.slice(1)
  const { matches } = await detectReadingVocab(container.outerHTML, notes, signal)
  const decorations: Decoration[] = []
  let cursor = 0
  for (const match of matches) {
    while (cursor < positions.length && positions[cursor].end <= match.start) cursor++
    for (let index = cursor; index < positions.length && positions[index].start < match.end; index++) {
      const span = positions[index]
      const from = span.position + Math.max(match.start, span.start) - span.start
      const to = span.position + Math.min(match.end, span.end) - span.start
      if (from < to) decorations.push(Decoration.inline(from, to, {
        'data-writing-note': match.noteId,
        class: 'writing-vocab-link',
        title: 'Mở thẻ: ' + match.word,
      }))
    }
  }
  return { decorations: DecorationSet.create(doc, decorations), count: matches.length }
}
