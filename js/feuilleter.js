/* Livre à feuilleter : fonctionnement repris tel quel de la maquette (clic à droite pour tourner, à gauche pour revenir,
   flèches du clavier, glisser au doigt, bouton Début). Les images sont servies sous /livre-prive/img/, derrière le code d'accès. */
const N = 46, L = N / 2, book = document.getElementById('book'), leaves = [];   // 46 faces : couverture, pages de garde, pages 1 à 38, dos
let cur = 0;                                   // nombre de feuilles tournées
for (let i = 0; i < L; i++) {
  const leaf = document.createElement('div'); leaf.className = 'leaf';
  for (const [cls, k] of [['front', 2 * i], ['back', 2 * i + 1]]) {
    const f = document.createElement('div'); f.className = 'face ' + cls;
    const im = document.createElement('img'); im.alt = ''; im.loading = i < 3 ? 'eager' : 'lazy';
    im.src = '/livre-prive/img/f' + String(k).padStart(2, '0') + '.jpg'; f.appendChild(im); leaf.appendChild(f);
  }
  leaf.addEventListener('click', () => go(leaf.classList.contains('flipped') ? i : i + 1));
  book.appendChild(leaf); leaves.push(leaf);
}
function label() {
  if (cur === 0) return 'Couverture';
  if (cur === L) return 'Dos du livre';
  if (cur === 1 || cur === L - 1) return 'Page de garde';
  if (cur === 2) return 'Page 1';
  if (cur === L - 2) return 'Page 38';
  return 'Pages ' + (2 * cur - 4) + '-' + (2 * cur - 3);
}
function go(n) {
  cur = Math.max(0, Math.min(L, n));
  leaves.forEach((lf, i) => {
    const fl = i < cur; lf.classList.toggle('flipped', fl);
    const z = fl ? i + 1 : L - i;
    if (Math.abs(i - cur) <= 1 && lf.dataset.fl !== String(fl)) { lf.style.zIndex = L + 2; setTimeout(() => { lf.style.zIndex = z; }, 450); }
    else lf.style.zIndex = z;
    lf.dataset.fl = String(fl);
  });
  book.classList.toggle('closed-front', cur === 0); book.classList.toggle('closed-back', cur === L);
  document.getElementById('pos').textContent = label();
  document.getElementById('prev').disabled = cur === 0; document.getElementById('next').disabled = cur === L;
}
document.getElementById('prev').onclick = () => go(cur - 1);
document.getElementById('next').onclick = () => go(cur + 1);
document.getElementById('first').onclick = () => go(0);
addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(cur + 1); if (e.key === 'ArrowLeft') go(cur - 1); });
let sx = null;
book.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
book.addEventListener('touchend', e => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 45) { e.preventDefault(); go(cur + (dx < 0 ? 1 : -1)); } });
go(0);
