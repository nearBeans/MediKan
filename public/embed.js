const VALID_TYPES = ['anime', 'novel', 'manga'];
const VALID_STATUSES = ['plan', 'progress', 'done', 'dropped'];
const TYPE_LABELS = { anime: 'アニメ', novel: 'ラノベ', manga: 'マンガ' };
const GENERIC_STATUS_LABELS = {
  plan: '積み',
  progress: '進行中',
  done: '完了',
  dropped: '中断',
};

const params = new URLSearchParams(window.location.search);
const theme = ['light', 'dark', 'auto'].includes(params.get('theme'))
  ? params.get('theme')
  : 'auto';
document.documentElement.dataset.theme = theme;
if (params.get('bg') === 'transparent') {
  document.body.classList.add('transparent');
}

const type = VALID_TYPES.includes(params.get('type')) ? params.get('type') : '';
const statusParam = params.get('status');
const statuses = statusParam
  ? statusParam
      .split(',')
      .map((value) => value.trim())
      .filter((value) => VALID_STATUSES.includes(value))
  : VALID_STATUSES;

const root = document.getElementById('embed');

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function unit(itemType) {
  return itemType === 'anime' ? '話' : '巻';
}

function statusLabel(itemType, status) {
  if (!type) return GENERIC_STATUS_LABELS[status] || status;
  switch (status) {
    case 'plan':
      return '積み';
    case 'progress':
      return itemType === 'anime' ? '視聴中' : '読書中';
    case 'done':
      return itemType === 'anime' ? '見終わった' : '読み終わった';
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

function createItem(item) {
  const cover = el('div', { class: 'cover' });
  if (item.cover_url) {
    const img = el('img', { src: item.cover_url, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => {
      img.remove();
      cover.textContent = (item.title || '?').trim().charAt(0) || '?';
    });
    cover.append(img);
  } else {
    cover.textContent = (item.title || '?').trim().charAt(0) || '?';
  }

  const meta = el('div', { class: 'item-meta' }, el('span', { text: progressText(item) }));
  if (!type) {
    meta.append(el('span', { class: 'type-badge', text: TYPE_LABELS[item.type] || item.type }));
  }
  if (item.rating) {
    meta.append(el('span', { class: 'rating', text: '★'.repeat(item.rating) }));
  }

  return el(
    'div',
    { class: 'item', title: item.note || item.title },
    cover,
    el(
      'div',
      { class: 'item-main' },
      el('div', { class: 'item-title', text: item.title }),
      meta
    )
  );
}

function render(items) {
  root.textContent = '';
  if (items.length === 0) {
    root.append(el('div', { class: 'empty', text: 'アイテムはありません' }));
    return;
  }

  for (const status of statuses) {
    const groupItems = items
      .filter((item) => item.status === status)
      .sort((a, b) => a.position - b.position || a.id - b.id);
    if (groupItems.length === 0) continue;

    const cards = el('div', { class: 'cards' });
    for (const item of groupItems) cards.append(createItem(item));

    root.append(
      el(
        'section',
        { class: 'group' },
        el(
          'div',
          { class: 'group-head' },
          el('span', {
            class: 'group-title',
            text: statusLabel(type, status),
          }),
          el('span', { class: 'group-count', text: String(groupItems.length) })
        ),
        cards
      )
    );
  }
}

async function load() {
  try {
    const query = type ? `?type=${encodeURIComponent(type)}` : '';
    const res = await fetch(`/api/items${query}`);
    if (!res.ok) throw new Error(`読み込みに失敗しました (${res.status})`);
    const all = await res.json();
    render(all.filter((item) => statuses.includes(item.status)));
  } catch (err) {
    root.textContent = '';
    root.append(el('div', { class: 'error', text: err.message || '読み込みに失敗しました' }));
  }
}

load();
