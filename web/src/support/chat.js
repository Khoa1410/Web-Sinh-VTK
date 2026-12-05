import { linkKnowledgeTerms } from '../library/knowledge-links.js';
import {
  candidatePassages, collectAnswerContext, coversRelationship, extractPassages, findConceptConnection, findFunctionalExcerpt,
  findRelatedSections, findSectionsMentioning, reasoningPassages, resolveSupportFollowUp, selectDefinitionComparison, selectDirectExcerpt,
  selectKeywordExcerpt, splitSupportQuestion, supportContext,
} from './knowledge.js';
import { chooseExcerpts, describeModelError, loadSupportModel, maxModelPassages } from './model.js';

function passageText(passage) {
  if (passage.kind !== 'fact') return passage.text;
  const { subject, value } = passage;
  switch (passage.focus) {
    case 'Khuôn': return `${subject} dùng ${value} làm khuôn.`;
    case 'Sản phẩm': return `${subject} tạo ra ${value}.`;
    case 'Enzyme': return `Enzyme xúc tác quá trình ${subject.toLowerCase()} là ${value}.`;
    case 'Chiều chuyển đổi': return `${subject} chuyển thông tin theo chiều ${value}.`;
    default: return passage.text;
  }
}

export function initSupportChat(loadStudyPages, loadModel = loadSupportModel) {
  const chat = document.getElementById('support-chat');
  const log = document.getElementById('support-log');
  const form = document.getElementById('support-form');
  const input = document.getElementById('support-question');
  const send = form.querySelector('button');
  const status = document.getElementById('support-status');
  const canRunModel = isSecureContext && typeof Worker === 'function' && typeof WebAssembly === 'object';
  let passages = [];
  let complete = false;
  let previous = null;
  let model = null;
  let modelLoading;
  let pendingAnswer;
  const observer = canRunModel && typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      const mobileLayout = matchMedia('(max-width: 48rem), (pointer: coarse)').matches;
      if (!mobileLayout && entries.some(entry => entry.isIntersecting)) void startInBackground();
    }, { rootMargin: '120px' })
    : null;

  function appendToLog(element, scroll = false) {
    const nearBottom = log.scrollHeight - log.clientHeight - log.scrollTop < 24;
    log.hidden = false;
    log.append(element);
    if (nearBottom || scroll) log.scrollTop = element.offsetTop;
  }

  function sourceLink({ href, title, heading }) {
    const link = document.createElement('a');
    link.className = 'support-source';
    link.href = href;
    link.textContent = [title, heading].filter(Boolean).join(' · ');
    return link;
  }

  function sourceList(sources) {
    const list = document.createElement('ul');
    list.className = 'support-sources';
    for (const source of sources) {
      const item = document.createElement('li');
      item.append(sourceLink(source));
      list.append(item);
    }
    return list;
  }

  function createMessage(author, content) {
    const message = document.createElement('div');
    message.className = 'support-message';
    if (author === 'Bạn') message.classList.add('from-user');
    const name = document.createElement('p');
    name.className = 'support-author';
    name.textContent = author;
    message.append(name, content);
    return message;
  }

  function answerContent(answers, details) {
    const fragment = document.createDocumentFragment();
    const sources = new Map();
    function appendPassage(passage) {
      if (passage.bridge) {
        const summary = document.createElement('p');
        summary.className = 'support-answer-part';
        summary.textContent = `${passage.bridge} là khái niệm nối hai ý dưới đây.`;
        linkKnowledgeTerms(summary);
        fragment.append(summary);
      }
      if (!sources.has(passage.href)) sources.set(passage.href, sources.size + 1);
      const index = sources.get(passage.href);
      const part = document.createElement('p');
      part.className = 'support-answer-part';
      part.textContent = passageText(passage);
      linkKnowledgeTerms(part);
      const citation = document.createElement('a');
      citation.className = 'support-source support-citation';
      citation.href = passage.href;
      citation.textContent = `[${index}]`;
      citation.setAttribute('aria-label', `Nguồn ${index} · ${passage.title} · ${passage.heading}`);
      citation.title = `${passage.title} · ${passage.heading}`;
      part.append(' ', citation);
      fragment.append(part);
    }

    answers.forEach(appendPassage);
    if (details.length) {
      const heading = document.createElement('p');
      heading.className = 'support-answer-detail';
      heading.textContent = 'Thông tin bổ sung';
      fragment.append(heading);
      details.forEach(appendPassage);
    }
    return fragment;
  }

  function addSearchResults(sources) {
    const results = document.createElement('div');
    results.className = 'support-results';
    if (sources.length) {
      const label = document.createElement('p');
      label.className = 'support-author';
      label.textContent = 'Kết quả liên quan';
      results.append(label, sourceList(sources));
    } else {
      results.append(sourceLink({ href: '#tim-kiem', title: 'Mở tìm kiếm trên trang' }));
    }
    appendToLog(results);
    return results;
  }

  async function findAnswers(question) {
    const exact = candidatePassages(question, passages);
    const direct = selectDirectExcerpt(question, exact) ?? findFunctionalExcerpt(question, passages);
    if (direct) return { answers: [direct] };
    const definitions = selectDefinitionComparison(question, passages);
    if (definitions.length) return { answers: definitions };
    const connection = findConceptConnection(question, passages);
    if (connection.length) return { answers: connection };
    const candidates = model || modelLoading ? reasoningPassages(question, passages, maxModelPassages) : [];
    if (model && candidates.length) {
      status.textContent = 'Đang đối chiếu các đoạn trong bài…';
      try {
        const selected = await chooseExcerpts(model, question, candidates);
        if (selected.length && coversRelationship(question, selected, passages)) return { answers: selected };
      } catch (error) {
        console.warn('Support lookup could not use the local model', describeModelError(error));
        void model.exit().catch(() => {});
        model = null;
      }
    }
    const fallback = selectKeywordExcerpt(question, exact);
    if (fallback && coversRelationship(question, [fallback], passages)) return { answers: [fallback] };
    return { answers: [], waiting: Boolean(modelLoading && candidates.length) };
  }

  async function retryPendingAnswer() {
    if (!model || !pendingAnswer || send.disabled) return;
    const { question, results } = pendingAnswer;
    pendingAnswer = undefined;
    send.disabled = true;
    try {
      const { answers } = await findAnswers(question);
      if (answers.length && results.isConnected) {
        const details = collectAnswerContext(question, answers, passages);
        const replacement = createMessage('Hỏi đáp', answerContent(answers, details));
        results.replaceWith(replacement);
        previous = supportContext(question, answers, passages);
      }
    } catch (error) {
      console.warn('Support lookup could not retry the pending question', error);
    } finally {
      send.disabled = false;
      status.textContent = '';
    }
  }

  function startInBackground() {
    const connection = navigator.connection;
    const limitedConnection = connection?.saveData || connection?.type === 'cellular'
      || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
    if (!canRunModel || model || modelLoading || limitedConnection || navigator.onLine === false || document.hidden) return;
    observer?.disconnect();
    const controller = new AbortController();
    const stopDownload = event => { if (!event.persisted) controller.abort(); };
    window.addEventListener('pagehide', stopDownload);
    modelLoading = loadModel(controller.signal).then(loaded => {
      model = loaded;
    }).catch(error => {
      if (!controller.signal.aborted) {
        console.warn('Support lookup could not load the local model', describeModelError(error));
      }
    }).finally(() => {
      modelLoading = undefined;
      window.removeEventListener('pagehide', stopDownload);
      if (model) void retryPendingAnswer();
      else pendingAnswer = undefined;
    });
  }

  input.addEventListener('focus', () => { void startInBackground(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || send.disabled) return;
    pendingAnswer = undefined;
    void startInBackground();
    send.disabled = true;
    input.value = '';
    const message = document.createElement('p');
    message.textContent = question;
    appendToLog(createMessage('Bạn', message), true);
    status.textContent = 'Đang tìm trong các bài học…';
    try {
      if (!complete) {
        const study = await loadStudyPages();
        passages = study.pages.flatMap(page => extractPassages(page.document, page));
        complete = study.complete;
      }
      const expanded = resolveSupportFollowUp(question, previous, passages);
      const sections = findSectionsMentioning(expanded, passages);
      if (sections) {
        if (sections.length) previous = supportContext(expanded, sections, passages);
        addSearchResults(sections.length ? sections : findRelatedSections(expanded, passages));
        return;
      }
      const groups = [];
      let context = previous;
      for (const part of splitSupportQuestion(question)) {
        const resolved = resolveSupportFollowUp(part, context, passages);
        const { answers, waiting } = await findAnswers(resolved);
        groups.push({ question: resolved, answers, waiting });
        if (answers.length) context = supportContext(resolved, answers, passages);
      }
      const answers = [...new Map(groups.flatMap(group => group.answers).map(answer => [answer.text, answer])).values()];
      if (answers.length) {
        previous = context;
        const seen = new Set(answers.map(answer => answer.text));
        const details = groups.flatMap(group => collectAnswerContext(group.question, group.answers, passages))
          .filter(detail => !seen.has(detail.text) && seen.add(detail.text));
        appendToLog(createMessage('Hỏi đáp', answerContent(answers, details)));
      }
      const unanswered = groups.filter(group => !group.answers.length);
      if (unanswered.length) {
        const matches = unanswered.flatMap(group => findRelatedSections(group.question, passages));
        if (!answers.length && unanswered.length === 1 && matches.length) {
          previous = supportContext(unanswered[0].question, [], passages) ?? previous;
        }
        const results = addSearchResults([...new Map(matches.map(match => [match.sectionHref, match])).values()].slice(0, 3));
        if (unanswered.length === 1 && unanswered[0].waiting) pendingAnswer = { question: unanswered[0].question, results };
      }
    } catch {
      addSearchResults(findRelatedSections(question, passages));
    } finally {
      send.disabled = false;
      status.textContent = '';
      void retryPendingAnswer();
    }
  });

  chat.hidden = false;
  observer?.observe(chat);
}
