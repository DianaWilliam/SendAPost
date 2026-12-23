import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search';
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view';
import { normalizeLanguage, translate } from '../i18n';
import { useSettingsStore } from '../state/settingsStore';

const MAX_COUNTED_MATCHES = 5000;

const ICON_SEARCH =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
const ICON_UP =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
const ICON_DOWN =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const ICON_CLOSE =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

function countMatches(
  view: EditorView,
  query: SearchQuery,
): { current: number; total: number; capped: boolean } {
  if (!query.valid || !query.search) {
    return { current: 0, total: 0, capped: false };
  }

  const cursor = query.getCursor(view.state.doc);
  const { from: selFrom, to: selTo } = view.state.selection.main;
  let total = 0;
  let current = 0;
  let capped = false;

  let next = cursor.next();
  while (!next.done) {
    total += 1;
    if (current === 0 && next.value.from === selFrom && next.value.to === selTo) {
      current = total;
    }
    if (total >= MAX_COUNTED_MATCHES) {
      capped = true;
      break;
    }
    next = cursor.next();
  }

  return { current, total, capped };
}

export function createSendaSearchPanel(view: EditorView): Panel {
  const getT = () => {
    const lang = normalizeLanguage(useSettingsStore.getState().settings.language);
    return (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) =>
      translate(lang, key, params);
  };

  let stateQuery = getSearchQuery(view.state);

  const dom = document.createElement('div');
  dom.className = 'cm-search cm-senda-search';
  dom.setAttribute('role', 'search');

  const inputWrap = document.createElement('div');
  inputWrap.className = 'cm-senda-search-input-wrap';

  const searchIcon = document.createElement('span');
  searchIcon.className = 'cm-senda-search-icon';
  searchIcon.setAttribute('aria-hidden', 'true');
  searchIcon.innerHTML = ICON_SEARCH;

  const input = document.createElement('input');
  input.type = 'text';
  input.name = 'search';
  input.setAttribute('main-field', 'true');
  input.className = 'cm-senda-search-input';
  input.spellcheck = false;
  input.value = stateQuery.search;

  const counter = document.createElement('span');
  counter.className = 'cm-senda-search-count';
  counter.setAttribute('aria-live', 'polite');

  inputWrap.appendChild(searchIcon);
  inputWrap.appendChild(input);
  inputWrap.appendChild(counter);

  const togglesWrap = document.createElement('div');
  togglesWrap.className = 'cm-senda-search-group';

  const makeToggle = (label: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-senda-search-toggle';
    btn.textContent = label;
    btn.setAttribute('aria-pressed', 'false');
    return btn;
  };

  const caseBtn = makeToggle('Aa');
  const wordBtn = makeToggle('\\b');
  const regexpBtn = makeToggle('.*');

  togglesWrap.appendChild(caseBtn);
  togglesWrap.appendChild(wordBtn);
  togglesWrap.appendChild(regexpBtn);

  const actionsWrap = document.createElement('div');
  actionsWrap.className = 'cm-senda-search-group';

  const makeIconBtn = (svg: string, name: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.name = name;
    btn.className = 'cm-senda-search-icon-btn';
    btn.innerHTML = svg;
    return btn;
  };

  const prevBtn = makeIconBtn(ICON_UP, 'prev');
  const nextBtn = makeIconBtn(ICON_DOWN, 'next');

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.name = 'select';
  allBtn.className = 'cm-senda-search-text-btn';

  const closeBtn = makeIconBtn(ICON_CLOSE, 'close');

  actionsWrap.appendChild(prevBtn);
  actionsWrap.appendChild(nextBtn);
  actionsWrap.appendChild(allBtn);
  actionsWrap.appendChild(closeBtn);

  dom.appendChild(inputWrap);
  dom.appendChild(togglesWrap);
  dom.appendChild(actionsWrap);

  const applyTranslations = () => {
    const t = getT();
    input.placeholder = t('editorSearch.placeholder');
    input.setAttribute('aria-label', t('editorSearch.placeholder'));
    caseBtn.title = t('editorSearch.matchCase');
    caseBtn.setAttribute('aria-label', t('editorSearch.matchCase'));
    wordBtn.title = t('editorSearch.wholeWord');
    wordBtn.setAttribute('aria-label', t('editorSearch.wholeWord'));
    regexpBtn.title = t('editorSearch.regexp');
    regexpBtn.setAttribute('aria-label', t('editorSearch.regexp'));
    prevBtn.title = t('editorSearch.previous');
    prevBtn.setAttribute('aria-label', t('editorSearch.previous'));
    nextBtn.title = t('editorSearch.next');
    nextBtn.setAttribute('aria-label', t('editorSearch.next'));
    allBtn.textContent = t('editorSearch.all');
    allBtn.title = t('editorSearch.selectAll');
    closeBtn.title = t('editorSearch.close');
    closeBtn.setAttribute('aria-label', t('editorSearch.close'));
  };

  const syncUi = (query: SearchQuery) => {
    stateQuery = query;
    caseBtn.setAttribute('aria-pressed', String(query.caseSensitive));
    wordBtn.setAttribute('aria-pressed', String(query.wholeWord));
    regexpBtn.setAttribute('aria-pressed', String(query.regexp));

    const t = getT();
    if (!query.search) {
      counter.textContent = '';
      counter.removeAttribute('data-state');
      inputWrap.removeAttribute('data-invalid');
      return;
    }

    if (!query.valid) {
      counter.textContent = t('editorSearch.invalidRegex');
      counter.setAttribute('data-state', 'error');
      inputWrap.setAttribute('data-invalid', 'true');
      return;
    }

    inputWrap.removeAttribute('data-invalid');
    const { current, total, capped } = countMatches(view, query);
    if (total === 0) {
      counter.textContent = t('editorSearch.noResults');
      counter.setAttribute('data-state', 'empty');
    } else {
      const totalLabel = capped ? `${total}+` : String(total);
      counter.textContent = `${current || 0} / ${totalLabel}`;
      counter.removeAttribute('data-state');
    }
  };

  const commit = (patch: Partial<{ search: string; caseSensitive: boolean; wholeWord: boolean; regexp: boolean }>) => {
    const nextQuery = new SearchQuery({
      search: patch.search ?? input.value,
      caseSensitive: patch.caseSensitive ?? stateQuery.caseSensitive,
      wholeWord: patch.wholeWord ?? stateQuery.wholeWord,
      regexp: patch.regexp ?? stateQuery.regexp,
      replace: stateQuery.replace,
    });
    view.dispatch({ effects: setSearchQuery.of(nextQuery) });
    syncUi(nextQuery);
  };

  input.addEventListener('input', () => {
    commit({ search: input.value });
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) {
        findPrevious(view);
      } else {
        findNext(view);
      }
      syncUi(getSearchQuery(view.state));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSearchPanel(view);
    }
  });

  caseBtn.addEventListener('click', () => {
    commit({ caseSensitive: !stateQuery.caseSensitive });
    input.focus();
  });

  wordBtn.addEventListener('click', () => {
    commit({ wholeWord: !stateQuery.wholeWord });
    input.focus();
  });

  regexpBtn.addEventListener('click', () => {
    commit({ regexp: !stateQuery.regexp });
    input.focus();
  });

  prevBtn.addEventListener('click', () => {
    findPrevious(view);
    syncUi(getSearchQuery(view.state));
  });

  nextBtn.addEventListener('click', () => {
    findNext(view);
    syncUi(getSearchQuery(view.state));
  });

  allBtn.addEventListener('click', () => {
    selectMatches(view);
    syncUi(getSearchQuery(view.state));
  });

  closeBtn.addEventListener('click', () => {
    closeSearchPanel(view);
    view.focus();
  });

  applyTranslations();
  syncUi(stateQuery);

  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      applyTranslations();
      const nextQuery = getSearchQuery(update.state);
      const queryChanged = !nextQuery.eq(stateQuery);
      if (queryChanged && document.activeElement !== input) {
        input.value = nextQuery.search;
      }
      if (queryChanged || update.docChanged || update.selectionSet) {
        syncUi(nextQuery);
      }
    },
    mount() {
      input.select();
      input.focus();
    },
  };
}
