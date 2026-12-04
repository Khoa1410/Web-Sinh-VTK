import {
  candidatePassages, collectAnswerContext, expandComparisonFollowUp, findSectionsMentioning, loadPassages,
  selectDirectExcerpt, selectKeywordExcerpt, selectRelatedSection, splitSupportQuestion,
} from './knowledge.js';
import { chooseExcerpts, describeModelError, loadSupportModel } from './model.js';

export function initSupportChat() {
  const chat = document.getElementById('support-chat');
  const log = document.getElementById('support-log');
  const form = document.getElementById('support-form');
  const input = document.getElementById('support-question');
  const send = form.querySelector('button');
  const status = document.getElementById('support-status');
  const canRunModel = isSecureContext && typeof Worker === 'function' && typeof WebAssembly === 'object';
  let passages = null;
  let lastAnswer = null;
  let model = null;
  let modelRequested = false;
  const observer = canRunModel && typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
      const mobileLayout = matchMedia('(max-width: 48rem), (pointer: coarse)').matches;
      if (!mobileLayout && entries.some(entry => entry.isIntersecting)) void startInBackground();
    }, { rootMargin: '120px' })
    : null;

  function addMessage(author, text, sources = [], related = false) {
    const message = document.createElement('div');
    message.className = 'support-message';
    if (author === 'Bạn') message.classList.add('from-user');
    const name = document.createElement('p');
    name.className = 'support-author';
    name.textContent = author;
    const body = document.createElement('p');
    body.textContent = text;
    message.append(name, body);
    if (sources.length) {
      const list = sources.length > 1 ? document.createElement('ul') : null;
      for (const passage of sources) {
        const source = document.createElement('a');
        source.className = 'support-source';
        source.href = passage.href;
        const label = `${passage.title} · ${passage.heading}`;
        source.textContent = list ? label : `${related ? 'Mục liên quan trong bài' : 'Đọc trong bài'} ${label}`;
        if (list) {
          const item = document.createElement('li');
          item.append(source);
          list.append(item);
        } else {
          message.append(source);
        }
      }
      if (list) {
        list.className = 'support-sources';
        message.append(list);
      }
    }
    const nearBottom = log.scrollHeight - log.clientHeight - log.scrollTop < 24;
    log.hidden = false;
    log.append(message);
    if (nearBottom || author === 'Bạn') log.scrollTop = message.offsetTop;
  }

  async function findAnswers(question) {
    const candidates = candidatePassages(question, passages, { allowPartial: Boolean(model) });
    const direct = selectDirectExcerpt(question, candidates);
    if (direct) return [direct];
    if (model) {
      try {
        return await chooseExcerpts(model, question, candidates);
      } catch (error) {
        console.warn('Support lookup could not use the local model', describeModelError(error));
        void model.exit().catch(() => {});
        model = null;
      }
    }
    const excerpt = selectKeywordExcerpt(question, candidates);
    return excerpt ? [excerpt] : [];
  }

  async function startInBackground() {
    const connection = navigator.connection;
    const limitedConnection = connection?.saveData || connection?.type === 'cellular'
      || ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
    if (!canRunModel || modelRequested || limitedConnection || navigator.onLine === false || document.hidden) return;
    modelRequested = true;
    observer?.disconnect();
    const controller = new AbortController();
    const stopDownload = event => { if (!event.persisted) controller.abort(); };
    window.addEventListener('pagehide', stopDownload);
    try {
      model = await loadSupportModel(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        console.warn('Support lookup could not load the local model', describeModelError(error));
      }
    } finally {
      window.removeEventListener('pagehide', stopDownload);
    }
  }

  input.addEventListener('focus', () => { void startInBackground(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || send.disabled) return;
    void startInBackground();
    send.disabled = true;
    input.value = '';
    addMessage('Bạn', question);
    status.textContent = 'Đang tìm trong các bài học…';
    try {
      passages ??= await loadPassages();
      const expanded = expandComparisonFollowUp(question, lastAnswer);
      const sections = findSectionsMentioning(expanded, passages);
      if (sections) {
        lastAnswer = null;
        const summary = sections.length ? `Mình tìm thấy ${sections.length} mục có nhắc đến nội dung bạn hỏi.`
          : 'Mình chưa tìm thấy mục nào nhắc đến nội dung bạn hỏi.';
        addMessage('Hỏi đáp', summary, sections);
        return;
      }
      const questions = splitSupportQuestion(expanded);
      const groups = [];
      for (const part of questions) groups.push(await findAnswers(part));
      const selected = questions.length > 1 ? groups.map(group => group[0]).filter(Boolean) : groups[0];
      const answers = [...new Set(selected)];
      lastAnswer = answers[0] ?? null;
      if (answers.length) {
        const details = collectAnswerContext(expanded, answers, passages);
        const cited = [...answers, ...details];
        const sources = cited.filter((answer, i) => cited.findIndex(item => item.href === answer.href) === i);
        const body = answers.map(answer => answer.text).join('\n\n');
        const text = details.length ? `${body}\n\nThông tin bổ sung\n${details.map(detail => detail.text).join('\n\n')}` : body;
        const incomplete = groups.some(group => group.length === 0);
        addMessage('Hỏi đáp', incomplete ? `Mình tìm thấy thông tin cho một phần câu hỏi.\n\n${text}` : text, sources);
      } else {
        const related = selectRelatedSection(expanded, passages);
        addMessage('Hỏi đáp', 'Mình chưa tìm thấy câu trả lời trong các bài học.', related ? [related] : [], true);
      }
    } catch {
      addMessage('Hỏi đáp', 'Chưa đọc được nội dung bài học. Bạn hãy kiểm tra kết nối rồi gửi lại câu hỏi.');
    } finally {
      send.disabled = false;
      status.textContent = '';
    }
  });

  chat.hidden = false;
  observer?.observe(chat);
}
