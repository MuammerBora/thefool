// BUDALA — Küçük DOM yardımcıları
// Ekranlar eleman oluştururken hep bunu kullanır. Metin her zaman textContent ile basılır (güvenli).

// el('button', 'btn', 'Metin') -> <button class="btn">Metin</button>
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

// Menü düğmesi: kilitliyse tıklanmaz ve yanında "yakında" etiketi görünür
export function menuButton(label, onClick, { locked = false, lockedLabel = '' } = {}) {
  const button = el('button', 'menu-btn', label);
  if (locked) {
    button.disabled = true;
    button.append(el('span', 'tag', lockedLabel));
  } else {
    button.addEventListener('click', onClick);
  }
  return button;
}
