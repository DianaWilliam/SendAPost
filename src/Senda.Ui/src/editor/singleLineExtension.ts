import { completionStatus } from '@codemirror/autocomplete';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';

const blockNewlinesFilter = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) {
    return tr;
  }

  let hasNewline = false;
  tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
    if (inserted.lines > 1 || inserted.toString().includes('\r')) {
      hasNewline = true;
    }
  });

  if (!hasNewline) {
    return tr;
  }

  const strippedChanges: Array<{ from: number; to: number; insert: string }> = [];
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    strippedChanges.push({
      from: fromA,
      to: toA,
      insert: inserted.toString().replace(/[\r\n]+/g, ''),
    });
  });

  return {
    changes: strippedChanges,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
  };
});

export function createSingleLineExtension(onSubmitRef: { current?: () => void }): Extension {
  return [
    blockNewlinesFilter,
    Prec.highest(
      keymap.of([
        {
          key: 'Enter',
          run: (view) => {
            if (completionStatus(view.state) === 'active') {
              return false;
            }
            onSubmitRef.current?.();
            return true;
          },
        },
        {
          key: 'Mod-Enter',
          run: () => {
            onSubmitRef.current?.();
            return true;
          },
        },
      ]),
    ),
  ];
}
