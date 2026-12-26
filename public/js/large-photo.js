// A click on a photo in the wall opens it on this page: whole, as large as the screen allows, in its own colours.
// Arrow keys, swipes and buttons go through all photos, also those that still wait behind "Show more".
// An open photo has an address of its own (/work#CODE, with the code of its Instagram post). Back closes it.
// Without this script, or with a modifier key, the link goes to Instagram.

const box = document.getElementById('large');
const stage = box.querySelector('.stage');
const count = box.querySelector('.count');
const name = box.querySelector('.name'); // only for screen readers
const post = box.querySelector('.post');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const codeOf = (photo) => photo.href.match(/\/(?:p|reel|tv)\/([\w-]+)/)?.[1] ?? '';

export function openLarge(list, photos) {
  const linkAt = (index) => list.children[index]?.querySelector('a');
  const wrap = (index) => (index + photos.length) % photos.length;
  let now = 0;
  let opener = null; // the link that was clicked, or null when the address asked for the photo
  let settling; // timer: the photo has stood still for a moment
  let loading = null; // the large copy that is on its way
  let isLeaving = false;
  let isKeyboard = false; // was the last input a key? Then show where the focus is.

  const page = () => location.pathname + location.search;
  const addressed = () => (location.hash.length > 1 ? photos.findIndex((photo) => `#${codeOf(photo)}` === location.hash) : -1);

  function fit(image) {
    const file = photos[now].large ?? photos[now];
    const scale = Math.min(stage.clientWidth / file.width, stage.clientHeight / file.height, 1);
    image.style.setProperty('--w', `${Math.round(file.width * scale)}px`);
    image.style.setProperty('--h', `${Math.round(file.height * scale)}px`);
  }

  // The copy from the wall is there at once. The large one takes its place when it has arrived.
  async function sharpen(image, photo) {
    if (!photo.large) return;
    const large = new Image();
    loading = large;
    large.src = photo.large.src;
    try {
      await large.decode();
    } catch {
      return; // not found, or stopped: the copy from the wall stays
    }
    if (!image.isConnected) return;
    image.src = photo.large.src;
    const next = photos[wrap(now + 1)];
    if (next.large && !navigator.connection?.saveData) new Image().src = next.large.src;
  }

  function show(index, from) {
    now = wrap(index);
    const photo = photos[now];
    const image = new Image();
    image.alt = photo.alt;
    image.src = photo.src;
    fit(image);
    stage.replaceChildren(image);
    count.textContent = `${now + 1} of ${photos.length}`;
    name.textContent = `, ${photo.alt}`;
    post.href = photo.href;
    for (const near of [now - 1, now + 1]) new Image().src = photos[wrap(near)].src;
    // Somebody may be hurrying through: the large copy and the address wait until the photo has stood still for a moment.
    settle();
    settling = setTimeout(() => {
      sharpen(image, photo);
      history.replaceState(history.state, '', `#${codeOf(photo)}`);
    }, 150);
    if (from && !calm.matches) grow(image, from);
  }

  function settle() {
    clearTimeout(settling);
    if (loading) loading.src = ''; // stops the download
    loading = null;
  }

  // It grows out of its place in the wall, and its colours come in.
  function grow(image, from) {
    const a = from.getBoundingClientRect();
    const b = image.getBoundingClientRect();
    const x = a.x + a.width / 2 - b.x - b.width / 2;
    const y = a.y + a.height / 2 - b.y - b.height / 2;
    image.animate([{ transform: `translate(${x}px, ${y}px) scale(${a.width / b.width})` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .7, .2, 1)' });
    image.animate([{ filter: 'grayscale(1)' }, { filter: 'grayscale(1)', offset: 0.3 }, { filter: 'grayscale(0)' }], { duration: 1100, easing: 'ease-out' });
  }

  function close() {
    isLeaving = false;
    settle();
    if (!stage.firstElementChild) return; // the browser may have closed the box itself, so box.open does not tell
    box.close();
    stage.replaceChildren();
    // Back to the photo that was open last, or, if it still waits behind "Show more", to where the visitor came from.
    const target = linkAt(now) ?? opener;
    // One frame later, because the browser first returns to where the page stood before.
    requestAnimationFrame(() => (target ? target.scrollIntoView({ block: 'nearest', behavior: 'instant' }) : showWall()));
    (target ?? linkAt(0)).focus({ preventScroll: true, focusVisible: isKeyboard });
    opener = null;
  }

  const showWall = () => list.parentElement.scrollIntoView({ block: 'start', behavior: 'instant' });

  // Opened with a click: one step back in the history closes it. Opened by its address: there is no step to go back.
  function leave() {
    if (isLeaving) return; // going back takes a moment, and a second step back would leave the page
    if (history.state?.isLarge) {
      isLeaving = true;
      history.back();
      return;
    }
    close();
    history.replaceState(null, '', page());
  }

  box.autofocus = true; // the box takes the focus when it opens, not the cross
  list.setAttribute('aria-label', 'Photos, each opens large');
  list.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (box.open) return;
    opener = link;
    history.pushState({ isLarge: true }, '');
    box.showModal();
    show([...list.children].indexOf(link.closest('li')), link.querySelector('img'));
  });

  addEventListener('popstate', () => { // back closes, forward opens again
    const index = addressed();
    if (index < 0) return close();
    if (!box.open) box.showModal();
    return show(index);
  });

  box.querySelector('.close').addEventListener('click', leave);
  box.querySelector('.previous').addEventListener('click', () => show(now - 1));
  box.querySelector('.next').addEventListener('click', () => show(now + 1));
  stage.addEventListener('click', (event) => { if (event.target === stage && event.detail < 2) leave(); }); // not the second half of a double click on the wall
  box.addEventListener('cancel', (event) => { // Escape
    event.preventDefault();
    leave();
  });
  box.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.key === 'ArrowRight') show(now + 1);
    if (event.key === 'ArrowLeft') show(now - 1);
  });
  addEventListener('keydown', () => { isKeyboard = true; }, true);
  addEventListener('pointerdown', () => { isKeyboard = false; }, true);

  visualViewport?.addEventListener('resize', () => { box.style.touchAction = visualViewport.scale > 1.05 ? 'auto' : ''; });
  let start = null; // of a swipe with one finger
  box.addEventListener('pointerdown', (event) => { start = event.isPrimary && event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY } : null; });
  box.addEventListener('pointerup', (event) => {
    if (!start || (visualViewport?.scale ?? 1) > 1.05) return; // zoomed in: the finger moves the picture
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (Math.abs(x) > 45 && Math.abs(x) > 1.5 * Math.abs(y)) show(now + (x < 0 ? 1 : -1));
  });

  new ResizeObserver(() => { if (stage.firstElementChild) fit(stage.firstElementChild); }).observe(stage);

  const asked = addressed();
  if (asked >= 0) {
    box.showModal();
    show(asked);
  } else if (location.hash.length > 1 && !document.getElementById(location.hash.slice(1))) {
    showWall(); // a photo that is not here, or not yet
  }
}
