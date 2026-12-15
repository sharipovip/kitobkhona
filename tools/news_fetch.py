#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
news_fetch.py — сборщик официальных новостей для «Китобхона».

Источники — ВСЕ сайты из раздела «Сомонаҳои давлатӣ», которые открываются
во встроенном браузере приложения (mmk.tj и подобные исключены):

  1. Президент          — API  https://controlpanel.president.tj/api/home-event?event_type=news&lang_id=1
                              (если API молчит — запасной разбор списка https://president.tj/news)
  2. АМИТ «Ховар»       — RSS  https://khovar.tj/feed/
  3. Вазорати корҳои хориҷӣ (МЗС) — HTML https://mfa.tj/tg/main/ittiloot/khabarho-va-ruidodho
                              (у сайта неполная цепочка сертификата — SSL не проверяем)
  4. Вазорати маориф    — HTML https://maorif.tj/news/other (новости встроены в Alpine JSON)
  5. Маркази миллии тестӣ — RSS https://ntc.tj/tj/?format=feed&type=rss
  6. Китобхонаи миллии Тоҷикистон — RSS https://kmt.tj/feed/
  7. Ҳокимияти Душанбе  — HTML https://dushanbe.tj
  8. Ҳокимияти Хатлон   — RSS  http://khatlon.tj/?feed=rss2 (ссылки http:// → открываются снаружи)

Берутся только новости за последние NEWS_HOURS часов (по умолчанию 24).
Источники ЧЕРЕДУЮТСЯ по кругу (round-robin) — в ленте всегда представлен
каждый сайт, а не один главный источник.
Результат: news.json в корне репозитория. Недоступный источник не ломает сборку.

Запуск: python3 tools/news_fetch.py  (или автоматически .github/workflows/news.yml)
"""

import hashlib
import html as htmllib
import json
import os
import re
import ssl
import time
import urllib.request
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime

NEWS_HOURS = int(os.environ.get('NEWS_HOURS', '24'))
MAX_ITEMS = int(os.environ.get('NEWS_MAX_ITEMS', '60'))
OUT_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'news.json')
UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 KitobkhonaNews/2.0'
TZ_TJ = timezone(timedelta(hours=5))  # Душанбе UTC+5


def log(msg):
    print('[%s] %s' % (datetime.now().strftime('%H:%M:%S'), msg), flush=True)


_FETCH_CACHE = {}
_PRES_API_NOTED = []


def fetch(url, retries=2, timeout=45, insecure=False):
    """GET с кэшем на время одного запуска: каждый URL скачивается один раз,
    даже если источник разбирается для окон 24 ч / 7 дн / 90 дн. Неудача тоже
    кэшируется, чтобы мёртвый сайт не ждал таймаут три раза подряд."""
    key = (url, insecure)
    if key not in _FETCH_CACHE:
        _FETCH_CACHE[key] = _fetch_once(url, retries=retries, timeout=timeout, insecure=insecure)
    return _FETCH_CACHE[key]


def _fetch_once(url, retries=2, timeout=45, insecure=False):
    """GET с повторами; проверка SSL включена по умолчанию.
    Для проблемных сертификатов можно задать NEWS_CA_BUNDLE=/path/to/chain.pem
    или явно включить ALLOW_INSECURE_TLS=1."""
    allow_insecure = os.environ.get('ALLOW_INSECURE_TLS', '0') == '1'
    ca_bundle = os.environ.get('NEWS_CA_BUNDLE', '').strip() or None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={
                'User-Agent': UA,
                'Accept': 'text/html,application/xhtml+xml,application/xml,application/json,*/*',
                'Accept-Language': 'tg,ru,en',
            })
            ctx = ssl.create_default_context(cafile=ca_bundle) if ca_bundle else ssl.create_default_context()
            if insecure and allow_insecure:
                if attempt == 1:
                    log('  ! SSL-проверка отключена по ALLOW_INSECURE_TLS=1 для %s' % url)
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
                return r.read().decode('utf-8', 'ignore')
        except Exception as e:
            if attempt == retries:
                log('  ! недоступно: %s (%s)' % (url, str(e)[:80]))
                return None
            time.sleep(2)


def clean(text):
    text = htmllib.unescape(text or '')
    text = re.sub(r'<[^>]+>', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


def cut(text, n=280):
    text = (text or '').strip()
    if len(text) <= n:
        return text
    return text[:n].rsplit(' ', 1)[0] + '…'


def first_image(raw_html, base):
    if not raw_html:
        return ''
    m = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', raw_html, re.I)
    if not m:
        return ''
    src = m.group(1).strip()
    if src.startswith('//'):
        src = 'https:' + src
    elif src.startswith('/'):
        src = base.rstrip('/') + src
    if not src.startswith(('http://', 'https://')) or src.endswith('.svg'):
        return ''
    return src


def in_window(dt, hours=None):
    if dt is None:
        return False
    try:
        return datetime.now(timezone.utc) - dt <= timedelta(hours=hours or NEWS_HOURS)
    except Exception:
        return False


NEWS_IMG_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'newsimg')
SITE_IMG_FOLDERS = {
    'Президенти Тоҷикистон': 'president',
    'АМИТ «Ховар»': 'khovar',
    'Вазорати корҳои хориҷӣ': 'mfa',
    'Вазорати маориф ва илм': 'maorif',
    'Маркази миллии тестӣ': 'ntc',
    'Китобхонаи миллии Тоҷикистон': 'kmt',
    'Ҳокимияти Душанбе': 'dushanbe',
    'Ҳокимияти Хатлон': 'khatlon',
}


NEWS_IMG_KEYWORDS = {
    # вазн 4-5 = мавзӯи асосӣ, 3 = қатъӣ, 2 = мувофиқ, 1 = захира
    'president/1.jpg': {'парчам': 3, 'рамзҳои давлатӣ': 3, 'истиқлолият': 2, 'идона': 2, 'ҷашн': 1},
    'president/2.jpg': {'қаср': 3, 'дарбор': 3, 'ҳукумат': 1, 'мақомот': 1},
    'president/3.jpg': {'памир': 3, 'бадахшон': 2, 'хоруғ': 2, 'кӯҳ': 1, 'дара': 1, 'водӣ': 1, 'кӯҳистон': 2, 'сайёҳӣ': 2},
    'president/4.jpg': {'маҷлис': 3, 'ҷаласа': 3, 'анҷуман': 3, 'суханронӣ': 3, 'вохӯрӣ': 3, 'самит': 3, 'форум': 3, 'иҷлос': 2, 'пайвастагӣ': 1, 'қабули сайёри': 4, 'қабули': 2},
    'president/5.jpg': {'нерӯгоҳ': 5, 'энергетик': 5, 'барқ': 4, 'сарбанд': 4, 'обанбор': 4, 'роғун': 4},
    'president/6.jpg': {'роҳ': 4, 'пул': 4, 'асфалт': 4, 'туннел': 3, 'сохтмон': 2, 'иншоот': 1},
    'president/7.jpg': {'гандум': 3, 'ҳосил': 3, 'кишоварзӣ': 3, 'деҳот': 2, 'аграр': 2, 'зироат': 2},
    'khovar/1.jpg': {'редаксия': 3, 'нашриёт': 3, 'нашр': 2, 'медиа': 2, 'хабарагӣ': 3},
    'khovar/2.jpg': {'телевизион': 3, 'видео': 3, 'оператор': 3, 'кино': 4, 'филм': 4, 'студия': 2, 'киношабака': 2, 'кинои': 4},
    'khovar/3.jpg': {'конференсия': 3, 'паём': 3, 'суханронӣ': 2, 'баёния': 3, 'баромад': 2},
    'khovar/4.jpg': {'рӯзнома': 3, 'маҷалла': 3, 'чоп': 3, 'нашрия': 3},
    'khovar/5.jpg': {'моҳвора': 3, 'пахши мустақим': 3, 'шабака': 2},
    'khovar/6.jpg': {'мусоҳиба': 3, 'журналист': 3, 'ҳабарнигор': 3, 'гузориш': 3},
    'khovar/7.jpg': {'студия': 2, 'хабарҳо': 1, 'барнома': 2, 'шаб': 1},
    'mfa/1.jpg': {'парчам': 3, 'сафорат': 3, 'дипломат': 2, 'аккредит': 2},
    'mfa/2.jpg': {'мулоқот': 3, 'гуфтушунид': 3, 'делегат': 2, 'сафари': 2},
    'mfa/3.jpg': {'смм': 3, 'маҷмаи умумӣ': 3, 'мубоҳиса': 2, 'байналмилал': 2, 'созмони милал': 3, 'ташкилот': 1},
    'mfa/4.jpg': {'ҷаҳон': 2, 'кишварҳо': 2, 'сиёсат': 2, 'хориҷа': 2},
    'mfa/5.jpg': {'меҳмон': 3, 'фурудгоҳ': 3, 'истиқбол': 3},
    'mfa/6.jpg': {'имзо': 3, 'шартнома': 3, 'санад': 2, 'ҳамкорӣ': 2, 'меморандум': 3},
    'maorif/1.jpg': {'синф': 3, 'дарс': 3, 'синфхона': 3, 'таълим': 2, 'муассисаи таҳсилотӣ': 2},
    'maorif/2.jpg': {'мактаб': 3, 'мактабҳо': 3, 'бинои таҳсилотӣ': 3},
    'maorif/3.jpg': {'хатм': 3, 'диплом': 3, 'фароғат': 3, 'ҷашн': 2, 'соли таҳсил': 3},
    'maorif/4.jpg': {'лаборатор': 3, 'эксперимент': 3, 'микроскоп': 3, 'илм': 2, 'олим': 2, 'пажӯҳиш': 3, 'фанн': 2},
    'maorif/5.jpg': {'донишгоҳ': 3, 'донишкада': 3, 'донишҷӯ': 3, 'студент': 2, 'университет': 3, 'магистр': 2, 'аспирант': 2},
    'maorif/6.jpg': {'китоб': 2, 'қалам': 2, 'дафтар': 2},
    'maorif/7.jpg': {'таҳсил': 3, 'муаллим': 3, 'омӯзгор': 3, 'устод': 2, 'курс': 2, 'такмили ихтисос': 3},
    'ntc/1.jpg': {'имтиҳон': 3, 'санҷиш': 3, 'тест': 3, 'марказҳои имтиҳонӣ': 4, 'имд': 3},
    'ntc/2.jpg': {'варақи ҷавоб': 3, 'пуркунӣ': 2},
    'ntc/3.jpg': {'конверт': 3, 'ҳуҷҷат': 2},
    'ntc/4.jpg': {'компютер': 3, 'рақамӣ': 3, 'онлайн': 3, 'электрон': 2, 'технологияҳои иттилоотӣ': 3, 'рақамикунонӣ': 3},
    'ntc/5.jpg': {'нақша': 3, 'ҷадвал': 3, 'тақвим': 3, 'вақт': 1, 'меъёр': 2},
    'ntc/6.jpg': {'шахсияти таҳсилотӣ': 4, 'корти': 2},
    'ntc/7.jpg': {'натича': 3, 'баҳо': 3, 'ғолиб': 3, 'супоридан': 2, 'ҷавобҳо': 2},
    'kmt/1.jpg': {'толори хониш': 3, 'китобхона': 3, 'хониш': 2},
    'kmt/2.jpg': {'китобхона': 3, 'фонд': 2, 'китоб': 2},
    'kmt/3.jpg': {'нусхаи хаттӣ': 4, 'мерос': 3, 'қадима': 2, 'ашьё': 2, 'дастнавис': 3, 'хаттӣ': 2},
    'kmt/4.jpg': {'китобҳо': 3, 'ражоъ': 3, 'зиёрат': 2},
    'kmt/5.jpg': {'чоп': 3, 'зарҳал': 3, 'китоби қадимӣ': 3},
    'kmt/6.jpg': {'феҳрист': 3, 'каталог': 3},
    # УНИВЕРСАЛЬӢ — мавзӯъҳои маъмултарини хабарҳо (барои ҳама сомонаҳо)
    'common/1.jpg': {'варзиш': 4, 'футбол': 4, 'чемпионат': 3, 'стадион': 4, 'бозиҳо': 4, 'бозиҳои': 4, 'варзишгар': 3, 'турнир': 3, 'делфии': 3},
    'common/2.jpg': {'фарҳанг': 4, 'консерт': 4, 'театр': 4, 'санъат': 3, 'мусиқӣ': 3, 'ҳунарманд': 3, 'фестивал': 3, 'намоиш': 3},
    'common/3.jpg': {'беморхона': 4, 'тиббӣ': 4, 'саломатӣ': 3, 'табобат': 3, 'бемор': 3, 'дору': 3, 'табиб': 3},
    'common/4.jpg': {'корхона': 4, 'истеҳсолот': 4, 'саноат': 4, 'соҳибкорӣ': 3, 'коргар': 3, 'завод': 4, 'цех': 3},
    'common/5.jpg': {'бозор': 4, 'савдо': 3, 'тиҷорат': 3, 'мағоза': 3, 'мол': 2, 'сабзавот': 5, 'пиёз': 5, 'мева': 4, 'қарибзамин': 3},
    'common/6.jpg': {'шаҳр': 2, 'кӯча': 3, 'боғ': 3, 'хиёбон': 4, 'фароғат': 3, 'фонтан': 4, 'ободонӣ': 3, 'тозагӣ': 3},
    'common/7.jpg': {'кӯл': 3, 'табиат': 3, 'сайёҳӣ': 3, 'истироҳат': 3, 'об': 2, 'мавзеъ': 2},
    'common/8.jpg': {'ҳосил': 4, 'ғалла': 4, 'гандум': 3, 'ҷамъоварӣ': 4, 'комбаин': 3, 'деҳқон': 3, 'кишоварзӣ': 3, 'агрологист': 4, 'логистик': 4},
    'common/9.jpg': {'кӯдакон': 4, 'кӯдакистон': 4, 'кӯдак': 3, 'тифл': 3, 'бачагона': 2},
    'common/10.jpg': {'бонк': 4, 'маблағ': 3, 'қарз': 3, 'иқтисод': 4, 'асъор': 3, 'арзиш': 2, 'сармоя': 3},
}


def site_image_for(source, url, text=''):
    """Фото для новости без своей картинки.
    1) ГЛОБАЛӢ: аз байни ҲАМАИ суратҳо (аз ҳама гурӯҳҳо + universal) бо калидвожаҳо
       он сурат интихоб мешавад, ки ба МАВЗӮИ хабар мувофиқ аст.
    2) Агар мавзӯъ муайян нашуд — сурати сомона аз маҷмӯи худаш (бо хеши суроҳа — устувор).
    3) Дар ақиб — скриншоти сомона."""
    t = ' ' + (text or '').lower() + ' '
    best, best_score = None, 0
    for key, kws in NEWS_IMG_KEYWORDS.items():
        score = sum(w for kw, w in kws.items() if kw in t)
        if score > best_score:
            best, best_score = key, score
    if best and best_score >= 3:
        return 'assets/newsimg/%s' % best
    folder = SITE_IMG_FOLDERS.get(source)
    if folder:
        d = os.path.join(NEWS_IMG_DIR, folder)
        try:
            files = sorted(f for f in os.listdir(d) if f.lower().endswith(('.jpg', '.jpeg', '.png')))
        except OSError:
            files = []
        if files:
            h = int(hashlib.md5(url.encode('utf-8')).hexdigest(), 16)
            return 'assets/newsimg/%s/%s' % (folder, files[h % len(files)])
    return SITE_SHOTS.get(source, '')


SITE_SHOTS = {
    'Президенти Тоҷикистон': 'assets/sites/president.jpg',
    'АМИТ «Ховар»': 'assets/sites/khovar.jpg',
    'Вазорати корҳои хориҷӣ': 'assets/sites/mfa.jpg',
    'Вазорати маориф ва илм': 'assets/sites/maorif.jpg',
    'Маркази миллии тестӣ': 'assets/sites/ntc.jpg',
    'Китобхонаи миллии Тоҷикистон': 'assets/sites/kmt.jpg',
    'Ҳокимияти Душанбе': 'assets/sites/dushanbe.jpg',
    'Ҳокимияти Хатлон': 'assets/sites/khatlon.jpg',
}


def mk_item(title, url, source, dt, image='', desc='', external=None, fallback=False):
    if external is None:
        external = url.startswith('http://')
    return {
        'title': cut(title, 130),
        'url': url,
        'source': source,
        'published': dt.astimezone(timezone.utc).isoformat(),
        'image': image or '',
        'desc': cut(desc, 280),
        'external': bool(external),
        'site': site_image_for(source, url, (title or '') + ' ' + (desc or '')),
        'fallback': bool(fallback),
    }


# ---------------------------------------------------------------- RSS ---
def parse_rss(xml, source, base, hours=None):
    items = []
    for m in re.finditer(r'<item>(.*?)</item>', xml, re.S):
        raw = m.group(1)
        t = re.search(r'<title[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</title>', raw, re.S)
        l = re.search(r'<link>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</link>', raw, re.S)
        d = re.search(r'<pubDate>(.*?)</pubDate>', raw)
        desc = re.search(r'<description>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</description>', raw, re.S)
        cdata = re.search(r'<content:encoded>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</content:encoded>', raw, re.S)
        title = clean(t.group(1) if t else '')
        url = clean(l.group(1) if l else '')
        if not title or not url:
            continue
        dt = None
        if d:
            try:
                dt = parsedate_to_datetime(d.group(1).strip())
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=TZ_TJ)
            except Exception:
                dt = None
        if not in_window(dt, hours):
            continue
        body = (cdata.group(1) if cdata else '') or (desc.group(1) if desc else '')
        items.append(mk_item(title, url, source, dt,
                             image=first_image(body, base),
                             desc=clean(body)))
    return items


# ----------------------------------------------------------- PRESIDENT ---
def _pres_dt(when):
    """Дата президента: «2026-11-24 06:00:00», «2026-11-24T06:00» или «24.11.2026 06.00»."""
    when = (when or '').strip()
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})', when)
    if m:
        try:
            return datetime(*(int(x) for x in m.groups()), tzinfo=TZ_TJ)
        except ValueError:
            return None
    dm = PRES_DATE_RE.search(when)
    if dm:
        d, mo, y, hh, mi = dm.groups()
        try:
            return datetime(int(y), int(mo), int(d), int(hh or 12), int(mi or 0), tzinfo=TZ_TJ)
        except ValueError:
            return None
    return None


def parse_president(json_text, hours=None, with_details=True):
    """API controlpanel.president.tj: data[] → title, id, publish_date."""
    try:
        d = json.loads(json_text)
        rows = d.get('data') or []
    except Exception:
        log('  Президент: API ответил не JSON: %s' % (json_text or '')[:80].replace('\n', ' '))
        return []
    items = []
    for it in rows:
        title = clean(it.get('title') or '')
        nid = it.get('id')
        if not title or not nid:
            continue
        when = it.get('publish_date') or it.get('news_date') or it.get('created_at') or ''
        dt = _pres_dt(when)
        if dt is None:
            continue
        if not in_window(dt, hours):
            continue
        items.append(mk_item(title, 'https://president.tj/event/news/%s' % nid,
                             'Президенти Тоҷикистон', dt,
                             desc=clean(it.get('description') or '')))
    # матни пурраи хабар аз саҳифаи тафсилотӣ (API ба рӯйхат расм намедиҳад)
    if with_details:
        for it in items[:12]:
            det = fetch('https://controlpanel.president.tj/api/event/show?id=%s' % it['url'].rsplit('/', 1)[-1], timeout=20)
            if not det:
                continue
            try:
                d = json.loads(det).get('data') or {}
            except Exception:
                continue
            text = d.get('text') or ''
            if text and not it['desc']:
                it['desc'] = cut(clean(text), 280)
            m = re.search(r'<img[^>]+src=["\']([^"\']+)["\']', text)
            if m and not it['image']:
                u = m.group(1).strip()
                if u.startswith('//'):
                    u = 'https:' + u
                elif u.startswith('/'):
                    u = 'https://president.tj' + u
                if u.startswith('https://'):
                    it['image'] = u
            # v102: НАСТОЯЩИЕ фото новости из API (flickr) — вместо наших картинок.
            # event/show картинку не даёт, а event-flickr-images — даёт (small/orig).
            if not it['image']:
                try:
                    nid2 = it['url'].rsplit('/', 1)[-1]
                    fl = fetch('https://controlpanel.president.tj/api/event-flickr-images?id=%s&lang_id=1' % nid2, timeout=20)
                    if fl:
                        fd = (json.loads(fl).get('data') or [])
                        small = [p.get('src') for p in fd if p.get('type') == 'small' and p.get('src')]
                        if small:
                            it['image'] = small[0]
                except Exception:
                    pass
            time.sleep(0.3)
    return items


# ------------------------------------------- PRESIDENT (запасной, сайт) ---
# API controlpanel.president.tj с 16.11.2026 отвечает HTTP 500, из-за этого лента
# президента пустела. Сам сайт president.tj/news работает — берём список оттуда.
KHOVAR_PRES_FEED = 'https://khovar.tj/category/president/feed/'
PRES_SITE_URLS = ('https://president.tj/news', 'https://president.tj/event/news')  # второй — раздел «Бештар»
PRES_EVENT_RE = re.compile(
    r'<a\b[^>]*?href="(?:https?://president\.tj)?/event/news/(\d+)[^"]*"[^>]*>(.*?)</a>', re.S | re.I)
PRES_DATE_RE = re.compile(r'(\d{2})\.(\d{2})\.(\d{4})(?:\s*(\d{1,2})[.:](\d{2}))?')


PRES_ID_RE = re.compile(r'/event/news/(\d+)')


def parse_president_site(html, hours=None, with_details=True):
    """Список president.tj/news: любые ссылки /event/news/ID; заголовок — текст ссылки,
    дата «ДД.ММ.ГГГГ ЧЧ.ММ» — ближайшая после ссылки (до следующей ссылки на новость)."""
    if not html:
        return []
    occ = list(PRES_ID_RE.finditer(html))
    titles, dates = {}, {}
    for idx, m in enumerate(occ):
        nid = m.group(1)
        end = m.end()
        stop = occ[idx + 1].start() if idx + 1 < len(occ) else len(html)
        seg = html[end:min(stop, end + 3000)]
        if nid not in titles:
            gt, close = seg.find('>'), seg.find('</a>')
            if gt != -1 and close > gt:
                t = clean(seg[gt + 1:close])
                if t:
                    titles[nid] = t
        if nid not in dates:
            dm = PRES_DATE_RE.search(clean(seg))
            if dm:
                dates[nid] = dm.groups()
    found = {}
    for nid, title in titles.items():
        if nid not in dates:
            continue
        d, mo, y, hh, mi = dates[nid]
        try:
            found[nid] = (title, datetime(int(y), int(mo), int(d), int(hh or 12), int(mi or 0), tzinfo=TZ_TJ))
        except ValueError:
            continue
    if not found:
        log('  Президент: ссылок /event/news/ID: %d, с заголовком и датой: 0' % len(set(m.group(1) for m in occ)))

    items = []
    for nid, (title, dt) in sorted(found.items(), key=lambda kv: kv[1][1], reverse=True):
        if not in_window(dt, hours):
            continue
        items.append(mk_item(title, 'https://president.tj/event/news/%s' % nid,
                             'Президенти Тоҷикистон', dt))
    # картинка и краткое описание — со страницы события (как раньше из API)
    if with_details:
        for it in items[:12]:
            page = fetch(it['url'], timeout=25)
            if not page:
                continue
            om = re.search(r'<meta[^>]+property="og:image"[^>]+content="([^"]+)"', page, re.I)
            if not om:
                om = re.search(r'<img[^>]+src="(https://live\.staticflickr\.com/[^"]+)"', page, re.I)
            if om and not it['image']:
                img = htmllib.unescape(om.group(1)).strip()
                if img.startswith('https://'):
                    it['image'] = img
            od = re.search(r'<meta[^>]+(?:property|name)="(?:og:)?description"[^>]+content="([^"]*)"', page, re.I)
            if od and not it['desc']:
                it['desc'] = cut(clean(od.group(1)), 280)
            time.sleep(0.2)
    return items


# -------------------------------------------------------------- MFA ---
def parse_mfa(html, hours=None):
    """Список: <li> <a href=…/view/ID/slug>Заголовок</a> <div class="text">…</div> <span class="date">DD.MM.YYYY HH:MM</span>"""
    items = []
    for m in re.finditer(
            r'<a href="(https://mfa\.tj/tg/main/view/[^"]+)"[^>]*>\s*(.*?)\s*</a>\s*'
            r'<div class="text">(.*?)</div>\s*<span class="date">([\d\.]+)(?:\s+(\d{2}:\d{2}))?</span>',
            html, re.S):
        url, title_raw, desc_raw, date_s, time_s = m.groups()
        title = clean(title_raw)
        if not title:
            continue
        try:
            dt = datetime.strptime(date_s.strip() + ' ' + (time_s or '12:00'), '%d.%m.%Y %H:%M').replace(tzinfo=TZ_TJ)
        except Exception:
            continue
        if not in_window(dt, hours):
            continue
        items.append(mk_item(title, url, 'Вазорати корҳои хориҷӣ', dt, desc=clean(desc_raw)))
    return items


# ------------------------------------------------------------ MAORIF ---
def js_unescape(s):
    """JS-строка в одинарных кавычках → Python: \\\\ → \\, \\' → ', \\/ → / …"""
    out = []
    i = 0
    simple = {'\\': '\\', "'": "'", '"': '"', 'n': '\n', 't': '\t', 'r': '\r', '/': '/', 'b': '\b', 'f': '\f'}
    while i < len(s):
        c = s[i]
        if c == '\\' and i + 1 < len(s):
            nxt = s[i + 1]
            if nxt in simple:
                out.append(simple[nxt]); i += 2; continue
            if nxt == 'u' and i + 5 < len(s):
                try:
                    out.append(chr(int(s[i + 2:i + 6], 16))); i += 6; continue
                except ValueError:
                    pass
        out.append(c)
        i += 1
    return ''.join(out)


def parse_maorif(html, hours=None):
    """Новости встроены в страницу как Alpine.data('news', … JSON.parse('…'))."""
    m = re.search(r"JSON\.parse\('(.*?)'\)", html, re.S)
    if not m:
        return []
    try:
        # JS-строка → обычный текст (\\u0022 → \u0022), затем JSON
        data = json.loads(js_unescape(m.group(1)))
    except Exception:
        return []
    items = []
    for it in data:
        title = clean(it.get('title') or '')
        slug = (it.get('slug') or '').strip()
        if not title or not slug:
            continue
        try:
            dt = datetime.strptime(it.get('createdAt', ''), '%d.%m.%Y').replace(tzinfo=TZ_TJ,
                hour=12)  # время не указано — берём полдень, чтобы не выпасть из окна
        except Exception:
            continue
        if not in_window(dt, hours):
            continue
        image = ''
        try:
            im = (it.get('image') or [{}])[0]
            image = (im.get('mobileUrl') or im.get('tabletUrl') or im.get('orgUrl') or '')
            image = image.replace('\\/', '/').replace('\\u002f', '/')
        except Exception:
            image = ''
        if image and not image.startswith('http'):
            image = 'https://maorif.tj' + image if image.startswith('/') else ''
        items.append(mk_item(title, 'https://maorif.tj/news/other/' + slug,
                             'Вазорати маориф ва илм', dt, image=image,
                             desc=clean(it.get('shortDescription') or '')))
    return items


# ----------------------------------------------------------- DUSHANBE ---
def parse_dushanbe(html, hours=None):
    """Главная dushanbe.tj: блоки <div class="item"> с датой и заголовком"""
    items = []
    for m in re.finditer(
            r'<div class="item">\s*<div class="thumb">\s*<a href="([^"]+)">(?:<img[^>]*src="([^"]+)"[^>]*>)?</a>\s*</div>\s*'
            r'<div class="info">\s*<div class="date">([\d\-]+)</div>\s*<div class="title"><a href="[^"]+">(.*?)</a></div>',
            html, re.S):
        url, img, date_s, title_raw = m.groups()
        title = clean(title_raw)
        if not title or not url:
            continue
        try:
            d = datetime.strptime(date_s.strip(), '%Y-%m-%d').replace(tzinfo=TZ_TJ, hour=12)
        except Exception:
            continue
        if not in_window(d, hours):
            continue
        image = ''
        if img:
            image = img if img.startswith('http') else 'https://dushanbe.tj' + img
        items.append(mk_item(title, url, 'Ҳокимияти Душанбе', d, image=image))
    return items


# ---------------------------------------------------------------- MAIN ---
def _news_keys(it):
    """Ключи для поиска дублей: адрес без параметров/слэша и заголовок+дата (одна и та же статья
    из двух источников — например, Ховар и раздел «Президент» Ховара)."""
    url = re.sub(r'^https?://(www\.)?', '', (it.get('url') or '').split('?')[0].rstrip('/').lower())
    title = re.sub(r'[\W_]+', '', (it.get('title') or '').lower())[:80]
    day = (it.get('published') or '')[:10]
    keys = ['u:' + url]
    if title:
        keys.append('t:%s|%s' % (title, day))
    return keys


def _unique(items, seen):
    """Оставляет первую встреченную статью; порядок — порядок источников (Президент раньше Ховара)."""
    out = []
    for it in items:
        keys = _news_keys(it)
        if any(k in seen for k in keys):
            continue
        seen.update(keys)
        out.append(it)
    return out


def main():
    # каждый источник: (имя, функция(hours) → список) — вызывается дважды:
    # сначала с окном 24ч; если пусто — с окном 7 дней (запасные, fallback:true)
    def src_president(h):
        # у президента новостей мало в день: берём за 14 дней, иначе в разделе остаётся одна новость
        h = max(h, 24 * 14)
        # 1) API (если жив; при сбое SSL — повтор без проверки); 2) список сайта president.tj
        api = 'https://controlpanel.president.tj/api/home-event?event_type=news&lang_id=1'
        x = fetch(api, timeout=30)
        if not x and os.environ.get('ALLOW_INSECURE_TLS', '0') == '1':
            x = fetch(api, timeout=30, insecure=True)
        if x:
            got = parse_president(x, hours=h)
            if got:
                return got
        elif not _PRES_API_NOTED:
            _PRES_API_NOTED.append(1)
            log('  Президент: API недоступен — берём ленту Ховара (раздел «Президент»)')
        # 2) RSS раздела «Президент» АМИТ «Ховар»: полный текст, дата, фото в описании
        x = fetch(KHOVAR_PRES_FEED, timeout=30)
        if x:
            got = parse_rss(x, 'Президенти Тоҷикистон', 'https://khovar.tj', hours=h)
            if got:
                return got
        # 3) список сайта president.tj (запасной)
        for url in PRES_SITE_URLS:
            page = fetch(url, timeout=45)
            if not page and os.environ.get('ALLOW_INSECURE_TLS', '0') == '1':
                page = fetch(url, timeout=45, insecure=True)
            got = parse_president_site(page, hours=h)
            if got:
                return got
            log('  Президент: %s — %s' % (url, 'страница не загружена' if not page else 'новостей не разобрано'))
        return []

    def src_khovar(h):
        x = fetch('https://khovar.tj/feed/', timeout=30)
        return parse_rss(x, 'АМИТ «Ховар»', 'https://khovar.tj', hours=h) if x else []

    def src_mfa(h):
        x = fetch('https://mfa.tj/tg/main/ittiloot/khabarho-va-ruidodho', timeout=45)
        if not x and os.environ.get('ALLOW_INSECURE_TLS', '0') == '1':
            x = fetch('https://mfa.tj/tg/main/ittiloot/khabarho-va-ruidodho', timeout=45, insecure=True)
        return parse_mfa(x, hours=h) if x else []

    def src_maorif(h):
        x = fetch('https://maorif.tj/news/other', timeout=45)
        return parse_maorif(x, hours=h) if x else []

    def src_ntc(h):
        x = fetch('https://ntc.tj/tj/?format=feed&type=rss', timeout=30)
        return parse_rss(x, 'Маркази миллии тестӣ', 'https://ntc.tj', hours=h) if x else []

    def src_kmt(h):
        x = fetch('https://kmt.tj/feed/', timeout=75)
        return parse_rss(x, 'Китобхонаи миллии Тоҷикистон', 'https://kmt.tj', hours=h) if x else []

    def src_dushanbe(h):
        x = fetch('https://dushanbe.tj', timeout=30)
        return parse_dushanbe(x, hours=h) if x else []

    def src_khatlon(h):
        x = fetch('http://khatlon.tj/?feed=rss2', timeout=60)
        return parse_rss(x, 'Ҳокимияти Хатлон', 'http://khatlon.tj', hours=h) if x else []

    sources = [
        ('Президент', src_president),
        ('Ховар', src_khovar),
        ('МЗС', src_mfa),
        ('Маориф', src_maorif),
        ('НТЦ', src_ntc),
        ('КМТ', src_kmt),
        ('Душанбе', src_dushanbe),
        ('Хатлон', src_khatlon),
    ]

    jobs = []
    seen = set()  # ключи уже добавленных статей — дубли между источниками не нужны
    status = {}  # состояние каждого источника — пишется в news.json (видно, что сломалось)
    for name, fn in sources:
        got = fn(NEWS_HOURS)
        fresh = len(got)
        if not got:
            # свежих нет — берём до 2 новейших за неделю, помечаем fallback
            older = fn(24 * 7)
            take = 2
            if not older:
                # совсем тихо — берём самую новую (до 90 дней), чтобы сайт был представлен
                older = fn(24 * 90)
                take = 1
            older.sort(key=lambda x: x['published'], reverse=True)
            for it in older[:take]:
                it['fallback'] = True
            got = older[:take]
            log('%s: свежих нет → %d запасных' % (name, len(got)))
        else:
            log('%s: %d свежих новостей' % (name, len(got)))
        got = _unique(got, seen)
        if not got:
            print('::warning::Источник «%s» не дал ни одной новости (проверьте сайт/API)' % name, flush=True)
        status[name] = {'fresh': fresh, 'shown': len(got)}
        got.sort(key=lambda x: x['published'], reverse=True)
        jobs.append((name, got))

    # чередование round-robin: по одной новости от каждого источника по кругу
    mixed = []
    i = 0
    while len(mixed) < MAX_ITEMS:
        took = False
        for _, lst in jobs:
            if i < len(lst):
                mixed.append(lst[i])
                took = True
                if len(mixed) >= MAX_ITEMS:
                    break
        if not took:
            break
        i += 1

    # дедупликация по URL
    seen = set()
    dedup = []
    for it in mixed:
        if it['url'] in seen:
            continue
        seen.add(it['url'])
        dedup.append(it)

    out = {
        'version': 3,
        'generatedAt': datetime.now(timezone.utc).isoformat(),
        'hours': NEWS_HOURS,
        'count': len(dedup),
        'sources': status,
        'items': dedup,
    }
    tmp = OUT_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, OUT_FILE)
    log('ГОТОВО: %d новостей → %s' % (len(dedup), os.path.abspath(OUT_FILE)))
    if not dedup:
        log('Новостей нет — файл всё равно записан (приложение скроет раздел).')


if __name__ == '__main__':
    main()
