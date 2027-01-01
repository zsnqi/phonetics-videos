'use strict';

let chapters, films, lessons, active;
const $ = selector => document.querySelector(selector);
const video = $('video'), player = $('#player'), seek = $('#seek');
const play = $('#play'), cc = $('#cc'), speed = $('#speed'), full = $('#full');
const controls = $('#controls'), end = $('#end'), failure = $('#failure');
const captions = $('#captions'), loading = $('#loading');
const key = 'phonetics-ch6-v1';
let saved;
try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
const stableId = id => typeof id === 'number' ? '6-' + id : id;
const watched = new Set((Array.isArray(saved?.watched) ? saved.watched : []).map(stableId));
const positions = saved?.positions || {};
if (saved?.id && Number.isFinite(saved.time)) positions[stableId(saved.id)] = saved.time;
let current, track, resume, dragging = false, subs = false, nativeScreen = false;
let rate = 1, hideTimer, jumpTimer, lastTap;

function clock(t) {
  return Math.floor(t/60) + ':' + String(Math.floor(t%60)).padStart(2,'0');
}

function openFilm(id) {
  const chapter = chapters.find(c => c.films.some(f => f.id === id)) || chapters[0];
  if (active !== chapter) {
    save();
    current = undefined;
    active = chapter;
    document.title = $('h1 span').textContent = chapter.title;
    $('ol').setAttribute('aria-label', 'مقاطع ' + chapter.title);
    $('nav').hidden = chapters.length < 2;
    $('nav').replaceChildren(...chapters.map(c => {
      const button = document.createElement('button');
      button.textContent = c.id;
      button.setAttribute('aria-label', c.title);
      button.setAttribute('aria-pressed', String(c === chapter));
      button.onclick = () => {
        if (active !== c) openFilm(c.films[0].id);
      };
      return button;
    }));
    films = chapter.films.map(f => {
      const path = 'videos/' + f.id.replace('-', '/');
      const url = ext => path + '.' + ext + '?v=' + f.version;
      return {...f, file:url('mp4'), poster:url('jpg'), thumb:url('jpg').replace('.jpg','-s.jpg'), vtt:url('vtt')};
    });
    $('ol').replaceChildren();
    $('ol').style.setProperty('--half', Math.ceil(films.length/2));
    lessons = films.map(makeLesson);
  }
  const index = Math.max(0,films.findIndex(f => f.id === id));
  if (current !== index) select(index, positions[films[index].id] || 0);
}

function makeLesson(film,index) {
  const li = document.createElement('li');
  li.innerHTML = `<button class="lesson">
    <span class="num">${index+1}</span>
    <img alt="" src="${film.thumb}">
    <span class="name"><span></span><small dir="ltr">${clock(film.seconds)}</small></span>
    <svg role="img" aria-label="تمت المشاهدة" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg>
  </button>`;
  li.querySelector('.name span').textContent = film.title;
  $('ol').append(li);
  const button = li.firstElementChild;
  button.querySelector('svg').toggleAttribute('hidden', !watched.has(film.id));
  button.addEventListener('click', () => {
    if (index !== current) {
      select(index, playbackPosition(film));
    }
    if (video.error) select(index, resume);
    if (player.getBoundingClientRect().top < 0) window.scrollTo(0,0);
    start();
  });
  return button;
}

function playbackPosition(film) {
  const time = positions[film.id] || 0;
  return time >= film.seconds ? 0 : time;
}

function save() {
  if (current === undefined || video.error || video.readyState < 1 || resume || dragging) return;
  const id = films[current].id;
  if (video.currentTime >= video.duration * .9 && !watched.has(id)) {
    watched.add(id);
    lessons[current].querySelector('svg').removeAttribute('hidden');
  }
  try {
    positions[id] = video.currentTime;
    localStorage.setItem(key, JSON.stringify({id, positions, watched:[...watched]}));
  } catch {}
}
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', save);

function select(index, position = 0) {
  save();
  video.pause();
  current = index;
  resume = position;
  const film = films[index];
  if (location.hash !== '#' + film.id) history.replaceState(null, '', '#' + film.id);
  lessons.forEach((item,i) => {
    if (i === index) item.setAttribute('aria-current','true');
    else item.removeAttribute('aria-current');
  });
  end.hidden = failure.hidden = captions.hidden = $('#jump').hidden = true;
  controls.hidden = false;
  $('#buffer').replaceChildren();
  video.poster = film.poster;
  video.setAttribute('aria-label',film.title);
  video.src = film.file;
  if (track) track.oncuechange = null;
  video.replaceChildren();
  track = null;
  cc.hidden = !film.captions;
  if (film.captions) {
    const element = document.createElement('track');
    element.kind = 'subtitles';
    element.srclang = 'ar';
    element.label = 'العربية';
    element.src = film.vtt;
    video.append(element);
    track = element.track;
    track.oncuechange = renderText;
    setTrack();
  }
  seek.max = film.seconds;
  $('#duration').textContent = clock(film.seconds);
  progress(resume);
  video.load();
  video.playbackRate = rate;
  reflectPlayback();
  loading.hidden = false;
}

function progress(t) {
  seek.value = t;
  seek.setAttribute('aria-valuetext',clock(t));
  $('#played').style.width = 100 * t / seek.max + '%';
  $('#now').textContent = clock(t);
}
function buffered() {
  if (!video.duration) return;
  const ranges = video.buffered;
  const bars = [];
  for (let i = 0; i < ranges.length; i++) {
    const bar = document.createElement('i');
    bar.style.left = 100 * ranges.start(i) / video.duration + '%';
    bar.style.width = 100 * (ranges.end(i)-ranges.start(i)) / video.duration + '%';
    bars.push(bar);
  }
  $('#buffer').replaceChildren(...bars);
}
video.onprogress = buffered;
video.onloadedmetadata = () => {
  seek.max = video.duration;
  $('#duration').textContent = lessons[current].querySelector('small').textContent = clock(video.duration);
  video.playbackRate = rate;
  if (resume > 0) video.currentTime = Math.min(resume,video.duration);
  if (resume >= video.duration && video.paused) showEnd();
  resume = 0;
  loading.hidden = video.paused || video.readyState >= 3;
  buffered();
  save();
};
video.ontimeupdate = () => {
  if (!dragging && !resume) progress(video.currentTime);
  save();
};
video.onwaiting = () => { if (!video.paused && failure.hidden) loading.hidden = false; };
video.onplaying = video.oncanplay = () => { loading.hidden = true; };
function failed() {
  if (!video.error) return;
  resume = video.currentTime || resume;
  loading.hidden = controls.hidden = end.hidden = captions.hidden = true;
  failure.hidden = false;
}
video.onerror = failed;
$('#retry').onclick = () => { select(current,resume); start(); };

let tappedAway = false;
function hide() {
  clearTimeout(hideTimer);
  tappedAway = true;
  player.classList.add('idle');
}
function reveal() {
  clearTimeout(hideTimer);
  tappedAway = false;
  player.classList.remove('idle');
  if (!video.paused && !dragging) {
    hideTimer = setTimeout(() => {
      if (!video.paused && !dragging && !controls.querySelector(':focus-visible')) {
        player.classList.add('idle');
      }
    },2500);
  }
}
function reflectPlayback() {
  player.classList.toggle('playing',!video.paused);
  play.setAttribute('aria-label',video.paused ? 'شغلي المقطع' : 'أوقفي المقطع مؤقتا');
  if (!video.paused || video.readyState >= 1) loading.hidden = video.paused || video.readyState >= 3;
  reveal();
}
function start() {
  if (video.ended) video.currentTime = 0;
  end.hidden = true;
  controls.hidden = false;
  video.play().catch(() => { reflectPlayback(); failed(); });
}
function toggle() {
  if (!failure.hidden) return;
  if (!end.hidden) $('#next').click();
  else if (video.paused) start();
  else video.pause();
}
video.onplay = reflectPlayback;
video.onpause = () => { reflectPlayback(); save(); };
play.onclick = toggle;
function showEnd() {
  save();
  controls.hidden = captions.hidden = loading.hidden = true;
  const next = films[current+1];
  $('#next span').textContent = next ? 'المقطع التالي' : 'أعيدي من البداية';
  $('#next strong').textContent = next?.title || '';
  end.hidden = false;
}
video.onended = showEnd;
video.onseeked = () => {
  if (video.ended && end.hidden && !dragging) showEnd();
};
$('#next').onclick = () => {
  const index = (current+1)%films.length;
  select(index, index === 0 ? 0 : playbackPosition(films[index]));
  start();
};

function moveTo(t) {
  if (!video.duration) return;
  $('#jump').hidden = true;
  end.hidden = true;
  controls.hidden = false;
  video.currentTime = Math.max(0,Math.min(video.duration,t));
  progress(video.currentTime);
  reveal();
}
function jump(delta) {
  if (!failure.hidden || !video.duration) return;
  moveTo(video.currentTime + delta);
  const hint = $('#jump');
  hint.style.left = delta > 0 ? '75%' : '25%';
  hint.textContent = delta > 0 ? '+10' : '−10';
  hint.hidden = false;
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => { hint.hidden = true; },530);
}
$('#back').onclick = () => jump(-10);
$('#forward').onclick = () => jump(10);
seek.onpointerdown = () => { dragging = true; reveal(); };
seek.oninput = () => moveTo(seek.valueAsNumber);
function release() {
  if (!dragging) return;
  dragging = false;
  moveTo(seek.valueAsNumber);
  if (video.ended) showEnd();
  save();
}
window.addEventListener('pointerup',release);
window.addEventListener('pointercancel',release);
video.onclick = e => {
  const half = e.clientX < video.getBoundingClientRect().left + video.clientWidth/2 ? -1 : 1;
  const time = performance.now();
  if (lastTap?.half === half && time-lastTap.time < 330) {
    jump(half*10);
    if (lastTap.wasHidden) hide();
    lastTap = null;
  } else {
    const wasHidden = player.classList.contains('idle');
    lastTap = {half,time,wasHidden};
    if (wasHidden) reveal();
    else hide();
  }
};
// After a click hides the buttons, the mouse shows them again only on a new visit or click.
player.onpointermove = e => { if (e.pointerType === 'mouse' && !tappedAway) reveal(); };
player.onpointerleave = e => { if (e.pointerType === 'mouse') tappedAway = false; };
player.onfocusin = reveal;
player.onfocusout = () => { if (!player.classList.contains('idle')) reveal(); };

function renderText() {
  if (!track) return;
  const text = Array.from(track.activeCues || [],cue => cue.getCueAsHTML().textContent).join('\n');
  captions.textContent = text;
  captions.hidden = !subs || !text || nativeScreen || !end.hidden || !failure.hidden;
}
function setTrack() {
  if (!track) return;
  track.mode = subs ? (nativeScreen ? 'showing' : 'hidden') : 'disabled';
  cc.setAttribute('aria-pressed',String(subs));
  renderText();
}
cc.onclick = () => { if (!track) return; subs = !subs; setTrack(); reveal(); };
speed.onclick = () => {
  const rates = [.75,1,1.25,1.5];
  rate = rates[(rates.indexOf(rate)+1)%rates.length];
  video.playbackRate = rate;
  speed.textContent = rate + '×';
  speed.setAttribute('aria-label','سرعة التشغيل ' + rate);
  reveal();
};

function screenState() {
  const active = !!document.fullscreenElement || player.classList.contains('fallback');
  player.classList.toggle('expanded',active);
  full.setAttribute('aria-label',active ? 'الخروج من ملء الشاشة' : 'ملء الشاشة');
  reveal();
}
video.addEventListener('webkitbeginfullscreen',() => { nativeScreen = true; setTrack(); });
video.addEventListener('webkitendfullscreen',() => { nativeScreen = false; setTrack(); });
document.addEventListener('fullscreenchange',screenState);
full.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (player.classList.contains('fallback')) player.classList.remove('fallback');
    else if (video.webkitEnterFullscreen && (/iPhone|iPod/.test(navigator.userAgent) || !player.requestFullscreen)) video.webkitEnterFullscreen();
    else await player.requestFullscreen();
  } catch { player.classList.add('fallback'); }
  screenState();
};
document.addEventListener('keydown',e => {
  if (current === undefined || e.altKey || e.metaKey || e.ctrlKey) return;
  switch (e.key.toLowerCase()) {
    case ' ':
      if (e.target.closest('.lesson,nav button,.overlay button')) return;
      toggle(); break;
    case 'arrowleft': jump(-10); break;
    case 'arrowright': jump(10); break;
    case 'f': full.click(); break;
    case 'c': cc.click(); break;
    case 'escape': player.classList.remove('fallback'); screenState(); break;
    default: return;
  }
  e.preventDefault();
});

async function init() {
  controls.hidden = true;
  loading.hidden = false;
  try {
    const response = await fetch('films.json', {cache:'no-cache'});
    if (!response.ok) throw Error('films.json');
    chapters = (await response.json()).chapters.filter(c => c.films.length);
    openFilm(location.hash.slice(1) || stableId(saved?.id));
    window.addEventListener('hashchange', () => openFilm(location.hash.slice(1)));
  } catch {
    loading.hidden = true;
    failure.hidden = false;
    $('#retry').onclick = () => location.reload();
  }
}
init();
