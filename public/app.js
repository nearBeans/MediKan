const TYPE_LABELS = { anime: 'アニメ', novel: 'ラノベ', manga: 'マンガ' };
const STATUSES = ['plan', 'progress', 'done', 'dropped'];

const state = {
  type: 'anime',
  items: [],
  editingId: null,
  token: localStorage.getItem('medikan_token') || '',
};

const board = document.getElementById('board');
const emptyHint = document.getElementById('empty-hint');
const toastEl = document.getElementById('toast');
const itemDialog = document.getElementById('item-dialog');
const itemForm = document.getElementById('item-form');
const itemDialogTitle = document.getElementById('item-dialog-title');
const deleteButton = document.getElementById('delete-button');
const tokenDialog = document.getElementById('token-dialog');
const tokenForm = document.getElementById('token-form');
const tokenInput = document.getElementById('token-input');

let toastTimer = null;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, value === true ? '' : value);
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function unit(type) {
  return type === 'anime' ? '話' : '巻';
}

function statusLabel(type, status) {
  switch (status) {
    case 'plan':
      return '積み';
    case 'progress':
      return type === 'anime' ? '視聴中' : '読書中';
    case 'done':
      return type === 'anime' ? '見終わった' : '読み終わった';
    case 'dropped':
      return '中断';
    default:
      return status;
  }
}

function progressText(item) {
  const u = unit(item.type);
  if (item.total !== null && item.total !== undefined) {
    return `${item.progress}/${item.total}${u}`;
  }
  return `${item.progress}${u}`;
}

function initial(title) {
  const trimmed = (title || '').trim();
  return trimmed ? Array.from(trimmed)[0] : '?';
}

function toast(message, isError = false) {
  toastEl.textContent = message;
  toastEl.classList.toggle('error', isError);
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3200);
}

function openTokenDialog() {
  tokenInput.value = state.token;
  if (!tokenDialog.open) tokenDialog.showModal();
  setTimeout(() => tokenInput.focus(), 30);
}

function closeAllMenus(except = null) {
  document.querySelectorAll('.card-menu').forEach((menu) => {
    if (menu !== except) menu.classList.add('hidden');
  });
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const error = new Error((data && data.error) || `エラー (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

function handleWriteError(err) {
  toast(err.message || '書き込みに失敗しました', true);
  if (err.status === 401 || err.status === 403 || err.status === 503) {
    openTokenDialog();
  }
}

async function load() {
  try {
    state.items = await api(`/api/items?type=${encodeURIComponent(state.type)}`);
    render();
  } catch (err) {
    toast(err.message || '読み込みに失敗しました', true);
  }
}

function createCard(item) {
  const cover = el('div', { class: 'card-cover' });
  if (item.cover_url) {
    const img = el('img', { src: item.cover_url, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => {
      img.remove();
      cover.textContent = initial(item.title);
    });
    cover.append(img);
  } else {
    cover.textContent = initial(item.title);
  }

  const meta = el('div', { class: 'card-meta' }, el('span', {
    class: 'progress-text',
    text: progressText(item),
  }));
  if (item.rating) {
    meta.append(el('span', {
      class: 'rating',
      text: '★'.repeat(item.rating) + '☆'.repeat(5 - item.rating),
      title: `評価 ${item.rating}/5`,
    }));
  }

  const plus = el('button', {
    class: 'plus-one',
    type: 'button',
    title: '進捗を1進める',
    text: '+1',
  });
  plus.addEventListener('click', (event) => {
    event.stopPropagation();
    increment(item);
  });

  const menu = el('div', { class: 'card-menu hidden' });
  menu.append(el('div', { class: 'menu-label', text: '移動先' }));
  for (const status of STATUSES) {
    if (status === item.status) continue;
    const button = el('button', { type: 'button', text: statusLabel(item.type, status) });
    button.addEventListener('click', () => {
      menu.classList.add('hidden');
      moveItem(item, status);
    });
    menu.append(button);
  }
  menu.append(el('div', { class: 'menu-label', text: '操作' }));
  const editButton = el('button', { type: 'button', text: '編集' });
  editButton.addEventListener('click', () => {
    menu.classList.add('hidden');
    openEdit(item);
  });
  const deleteBtn = el('button', { type: 'button', class: 'danger-text', text: '削除' });
  deleteBtn.addEventListener('click', () => {
    menu.classList.add('hidden');
    removeItem(item);
  });
  menu.append(editButton, deleteBtn);

  const menuToggle = el('button', {
    class: 'menu-toggle',
    type: 'button',
    'aria-label': 'メニュー',
    text: '⋯',
  });
  menuToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    closeAllMenus(menu);
    menu.classList.toggle('hidden');
  });

  const main = el(
    'div',
    { class: 'card-main' },
    el('h3', { class: 'card-title', text: item.title }),
    meta,
    el('div', { class: 'card-buttons' }, plus, menuToggle)
  );

  const card = el(
    'article',
    {
      class: 'card',
      draggable: 'true',
      'data-id': String(item.id),
      title: item.note || '',
    },
    cover,
    main,
    menu
  );

  card.addEventListener('dragstart', (event) => {
    event.dataTransfer.setData('text/plain', String(item.id));
    event.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
    closeAllMenus();
  });
  card.addEventListener('dragend', () => card.classList.remove('dragging'));

  return card;
}

function render() {
  board.textContent = '';

  for (const status of STATUSES) {
    const items = state.items
      .filter((item) => item.status === status)
      .sort((a, b) => a.position - b.position || a.id - b.id);

    const cards = el('div', { class: 'cards' });
    if (items.length === 0) {
      cards.append(el('div', { class: 'empty-column', text: 'なし' }));
    } else {
      for (const item of items) cards.append(createCard(item));
    }

    const column = el(
      'section',
      { class: 'column', 'data-status': status },
      el(
        'div',
        { class: 'column-head' },
        el('span', { class: 'column-title', text: statusLabel(state.type, status) }),
        el('span', { class: 'column-count', text: String(items.length) })
      ),
      cards
    );

    column.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      column.classList.add('drop-over');
    });
    column.addEventListener('dragleave', (event) => {
      if (!column.contains(event.relatedTarget)) column.classList.remove('drop-over');
    });
    column.addEventListener('drop', (event) => {
      event.preventDefault();
      column.classList.remove('drop-over');
      handleDrop(event, status, column);
    });

    board.append(column);
  }

  emptyHint.hidden = state.items.length > 0;
}

function handleDrop(event, status, column) {
  const id = Number(event.dataTransfer.getData('text/plain'));
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;

  const cards = Array.from(column.querySelectorAll('.card')).filter(
    (card) => Number(card.dataset.id) !== id
  );
  let nextId = null;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (event.clientY < rect.top + rect.height / 2) {
      nextId = Number(card.dataset.id);
      break;
    }
  }

  const targetItems = state.items
    .filter((entry) => entry.status === status && entry.id !== id)
    .sort((a, b) => a.position - b.position || a.id - b.id);
  const nextIndex = nextId === null
    ? targetItems.length
    : targetItems.findIndex((entry) => entry.id === nextId);
  const index = nextIndex < 0 ? targetItems.length : nextIndex;
  const prevItem = index > 0 ? targetItems[index - 1] : null;
  const nextItem = index < targetItems.length ? targetItems[index] : null;

  let position;
  if (prevItem && nextItem) position = (prevItem.position + nextItem.position) / 2;
  else if (prevItem) position = prevItem.position + 1;
  else if (nextItem) position = nextItem.position - 1;
  else position = 1;

  moveItem(item, status, position);
}

async function increment(item) {
  let progress = item.progress + 1;
  if (item.total !== null && item.total !== undefined && progress > item.total) {
    progress = item.total;
  }
  if (progress === item.progress) {
    toast('これ以上進められません');
    return;
  }
  try {
    await api(`/api/items/${item.id}`, { method: 'PATCH', body: { progress } });
    await load();
  } catch (err) {
    handleWriteError(err);
  }
}

async function moveItem(item, status, position) {
  if (position === undefined) {
    const target = state.items.filter((entry) => entry.status === status);
    const max = target.reduce((acc, entry) => Math.max(acc, entry.position), 0);
    position = max + 1;
  }
  try {
    await api(`/api/items/${item.id}/move`, {
      method: 'POST',
      body: { status, position },
    });
    await load();
  } catch (err) {
    handleWriteError(err);
  }
}

async function removeItem(item) {
  if (!window.confirm(`「${item.title}」を削除しますか？`)) return;
  try {
    await api(`/api/items/${item.id}`, { method: 'DELETE' });
    toast('削除しました');
    await load();
  } catch (err) {
    handleWriteError(err);
  }
}

function openAdd() {
  state.editingId = null;
  itemForm.reset();
  document.getElementById('field-type').value = state.type;
  document.getElementById('field-status').value = 'plan';
  document.getElementById('field-progress').value = '0';
  document.getElementById('field-total').value = '';
  document.getElementById('field-rating').value = '';
  itemDialogTitle.textContent = 'アイテムを追加';
  deleteButton.hidden = true;
  itemDialog.showModal();
  setTimeout(() => document.getElementById('field-title').focus(), 30);
}

function openEdit(item) {
  state.editingId = item.id;
  document.getElementById('field-type').value = item.type;
  document.getElementById('field-status').value = item.status;
  document.getElementById('field-title').value = item.title;
  document.getElementById('field-progress').value = String(item.progress);
  document.getElementById('field-total').value = item.total === null ? '' : String(item.total);
  document.getElementById('field-rating').value = item.rating === null ? '' : String(item.rating);
  document.getElementById('field-cover').value = item.cover_url || '';
  document.getElementById('field-note').value = item.note || '';
  itemDialogTitle.textContent = 'アイテムを編集';
  deleteButton.hidden = false;
  itemDialog.showModal();
  setTimeout(() => document.getElementById('field-title').focus(), 30);
}

async function submitItem(event) {
  event.preventDefault();
  const formData = new FormData(itemForm);
  const total = formData.get('total');
  const rating = formData.get('rating');
  const cover = formData.get('cover_url');
  const note = formData.get('note');
  const payload = {
    type: formData.get('type'),
    title: formData.get('title'),
    status: formData.get('status'),
    progress: Number(formData.get('progress') || 0),
    total: total === null || total === '' ? null : Number(total),
    rating: rating === null || rating === '' ? null : Number(rating),
    cover_url: cover === null || cover === '' ? null : cover,
    note: note === null || note === '' ? null : note,
  };

  try {
    if (state.editingId === null) {
      await api('/api/items', { method: 'POST', body: payload });
      toast('追加しました');
    } else {
      await api(`/api/items/${state.editingId}`, { method: 'PATCH', body: payload });
      toast('保存しました');
    }
    itemDialog.close();
    state.type = payload.type;
    syncTabs();
    await load();
  } catch (err) {
    handleWriteError(err);
  }
}

function syncTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.setAttribute('aria-selected', tab.dataset.type === state.type ? 'true' : 'false');
  });
}

function init() {
  const storedType = localStorage.getItem('medikan_type');
  if (TYPE_LABELS[storedType]) state.type = storedType;
  syncTabs();

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.type = tab.dataset.type;
      localStorage.setItem('medikan_type', state.type);
      syncTabs();
      load();
    });
  });

  document.getElementById('add-button').addEventListener('click', openAdd);
  document.getElementById('token-button').addEventListener('click', openTokenDialog);
  document.getElementById('cancel-button').addEventListener('click', () => itemDialog.close());
  document.getElementById('token-cancel').addEventListener('click', () => tokenDialog.close());
  document.getElementById('delete-button').addEventListener('click', () => {
    const item = state.items.find((entry) => entry.id === state.editingId);
    if (!item) return;
    if (!window.confirm(`「${item.title}」を削除しますか？`)) return;
    api(`/api/items/${item.id}`, { method: 'DELETE' })
      .then(() => {
        itemDialog.close();
        toast('削除しました');
        return load();
      })
      .catch(handleWriteError);
  });

  itemForm.addEventListener('submit', submitItem);

  tokenForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = tokenInput.value.trim();
    state.token = value;
    if (value) localStorage.setItem('medikan_token', value);
    else localStorage.removeItem('medikan_token');
    tokenDialog.close();
    toast(value ? 'トークンを保存しました' : 'トークンを削除しました');
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.card-menu') && !event.target.closest('.menu-toggle')) {
      closeAllMenus();
    }
  });

  load().then(() => {
    if (!state.token) openTokenDialog();
  });
}

init();
